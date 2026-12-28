/* global stocks, state, sourceState, priceAlertsState, crossSamples, quoteMonitor, serverClock:writable, networkOffline:writable, Stock1Risk */
import { streamTrades } from "./broker-stream.mjs";
import { OPEN } from "./model.mjs";

const code = "2330";
const iso = seconds => new Date(OPEN+seconds*1000).toISOString();

// Exercise the production socket -> SSE -> tape path, with synchronous in-memory transports.
// No network, background retries or timer-driven ordering in an experiment.
function connection() {
  const handlers = new Map();
  let feed, delivered;
  window.EventSource = class {
    constructor() { feed = this; }
    close() {}
  };
  window.startBrokerTape();
  if (!feed) throw Error("請回到前景重試");
  const socket = {
    on:(name,fn)=>handlers.set(name,fn),off:name=>handlers.delete(name),
    connect(){},subscribe(){},disconnect(){}
  };
  const response = {
    once(){},end(){},
    write(line) {
      const data = line.slice(6).trim();
      delivered = JSON.parse(data);
      feed.onmessage({data});
      return true;
    }
  };
  const stop = streamTrades({socket,code,response,valid:()=>true,release(){}});
  const emit = packet => handlers.get("message")(JSON.stringify(packet));
  emit({event:"subscribed",data:{symbol:code,channel:"trades"}});
  return {
    send(packet) {
      delivered = null;
      emit(packet);
      return delivered;
    },
    close() { feed.onerror(); stop(); window.stopBrokerTape(); }
  };
}

export function createExperiment(setTime,preset) {
  // This frame has no account and no audible side effects. Retain the original alert history.
  window.scheduleAlertSync = window.playAlertBeep = window.showToast = () => {};
  const stock = stocks.find(s=>s.code===code);
  const initial = structuredClone(stock);
  return ({fault,delay=135,skew=-180,correct=true,control=false})=>{
    if (document.hidden) throw Error("請回到前景重試");
    // The simulated transport owns disconnects, even if the host is already offline.
    if (networkOffline) networkOffline = false;
    const tape = ["duplicate","disconnect","late"].includes(fault);
    const mode = control ? "normal" : fault;
    const alert = preset();
    priceAlertsState.alerts = [alert];
    crossSamples.clear();
    if (serverClock) serverClock = null;
    Object.assign(stock,structuredClone(initial),{asOf:"",price:null,spark:[]});
    state.selectedCode = code;
    sourceState.selected = quoteMonitor.source = tape ? "broker" : "official";
    const trace = [];
    let channel;
    try {
      for (const [index,normal] of [1210,1225,1230,1215,1225].entries()) {
        const inject = index===1;
        const lag = ["late","delay"].includes(mode) && index>0 ? delay : 0;
        const received = 3600+index*10+lag;
        const local = received+(mode==="clock" ? skew : 0);
        setTime(local);
        if (mode==="clock" && correct) {
          window.observeServerClock(new Date(iso(received)).toUTCString(),Date.now(),Date.now());
        }
        const price = inject && ["missing","disconnect"].includes(mode) ? null : normal;
        let event = received;
        if (inject && mode==="old") event-=20;
        // The second packet arrives late. Subsequent events recover at normal cadence.
        if (inject) event-=lag;
        const before = crossSamples.get(alert.id);
        const priorTrigger = alert.triggeredAt;
        let shown, reason="", packet;
        if (tape) {
          if (mode==="disconnect" && inject) {
            channel.close();
            channel = null;
            reason = "串流中斷，清除穿越基準";
            shown = null;
            packet = {event:"disconnect"};
          } else {
            channel ??= connection();
            const serial = mode==="duplicate" && inject ? 1 : index+1;
            packet = {event:"data",channel:"trades",data:{symbol:code,serial,time:(OPEN+event*1000)*1000,price,size:2}};
            const forwarded = channel.send(packet);
            const priceEl = document.getElementById("streamPrice");
            shown = document.getElementById("streamTrade").hidden ? null : Number(priceEl.textContent.replaceAll(",",""));
            if (!forwarded && mode==="duplicate") reason = "序號 1 已處理，捨棄重複封包";
            else if (forwarded?.kind==="rejected" || !forwarded) reason = "逐筆落後超過 30 秒，暫停取樣";
          }
        } else {
          packet = {code,price,asOf:iso(event),sourceKind:"realtime",priceOrigin:"mis-z",
            source:"合成行情",exchange:"TWSE",previousClose:1190,priceStale:false};
          const old = window.olderQuote(stock,packet);
          window.mergeOfficialQuote(stock,packet);
          window.checkPriceAlerts(window.eligibleAlertQuoteCodes([packet]),{renderNow:false});
          shown = stock.price;
          const warning = window.quoteTimeWarning(Stock1Risk.quoteStamp(stock.asOf),window.marketNow());
          if (old) reason = "成交時間倒退，保留整筆較新快照";
          else if (stock.quoteMissing) reason = "缺少成交價，保留前價並清除基準";
          else if (warning) reason = warning+"，不納入提醒";
          else if (mode==="delay" && inject && delay>50) reason = "仍可顯示，但觀察間隔超過 60 秒";
          else if (mode==="clock" && window.serverClockOffset() && !alert.triggeredAt) reason = "依伺服器時間校正後取樣";
        }
        const fired = !priorTrigger && Boolean(alert.triggeredAt);
        const sample = crossSamples.get(alert.id);
        trace.push({packet,received:iso(received),device:iso(local),event:packet.event==="disconnect"?null:iso(event),
          decision:new Date(window.marketNow()).toISOString(),price,shown,fired,trigger:alert.triggeredAt??null,
          baseline:sample?.price??null,offset:window.serverClockOffset(),
          reason:reason || (fired ? "由 "+before.price+" 向上穿越 1,220" : priorTrigger ? "提醒已完成，不重複觸發" :
            !before && sample ? "建立穿越基準，首筆不觸發" : "更新穿越基準")});
      }
      return trace;
    } finally {
      channel?.close();
      window.stopBrokerTape();
    }
  };
}
