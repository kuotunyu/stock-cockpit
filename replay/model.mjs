export const OPEN = Date.parse("2026-09-07T01:00:00Z");
export const END = 16200;
export const disconnected = t => t >= 10800 && t < 10840;
// 重播的固定示範分類，不用於正式行情。
const sampleIndustries = ["半導體","電子製造","半導體","電子零組件","金融","航運","","半導體","美妝","電子製造","半導體","金融","半導體","光電","通信"];
export const symbols = [
  ["2330","台積電",1190,5], ["2317","鴻海",201,0.5], ["2454","聯發科",1420,5],
  ["2308","台達電",812,1], ["2881","富邦金",84,0.1], ["2603","長榮",194,0.5],
  ["0050","元大台灣50",61,0.05], ["6488","環球晶",421,0.5], ["6666","羅麗芬-KY",64,0.1],
  ["2382","廣達",274,0.5], ["3034","聯詠",543,1], ["2891","中信金",42,0.05],
  ["2303","聯電",46,0.05], ["3008","大立光",2280,5], ["2412","中華電",125,0.5]
].map(([code,name,previousClose,tick], i) => ({code,name,previousClose,tick,i,exchange:code==="6488"?"TPEx":"TWSE"}));

const round = n => Math.round(n*100)/100;
function priceAt({i,previousClose,tick}, t) {
  if (!i) {
    if (t < 3540) return 1200 + 5*Math.round(1.8*Math.sin(t/250)+Math.sin(t/97));
    if (t < 3600) return t < 3590 ? 1210 : 1215;
    if (t < 3670) return t < 3630 ? 1220 : 1230;
    if (t >= 7180 && t < 7300) return 1240 - 5*Math.min(17,Math.max(0,Math.floor((t-7200)/3)));
    if (t >= 10740 && t < 10920) return t < 10820 || (t >= 10870 && t < 10900) ? 1210 : 1230;
    return (t < 7200 ? 1240 : t < 10740 ? 1180 : 1230) + 5*Math.round(2*Math.sin(t/167)+Math.sin(t/47));
  }
  const drift = 0.017*Math.sin(t/1400+i)+0.012*Math.cos(t/310+i*4)+0.004*Math.sin(t/35+i);
  const shock = Math.max(0,Math.min(1,(t-7200)/45,(8100-t)/855));
  return round(tick*Math.round(previousClose*(1+drift-shock*0.04)/tick));
}

// Prefix extrema allow random access without leaking the afternoon into the morning.
const tape = new Map();
export function quote(symbol, seconds) {
  if (!tape.has(symbol)) {
    let high = -Infinity, low = Infinity;
    tape.set(symbol, Array.from({length:END/5+1}, (_, i) => {
      const price = priceAt(symbol,i*5);
      high = Math.max(high,price);
      low = Math.min(low,price);
      return {price,high,low};
    }));
  }
  const series = tape.get(symbol);
  const {code,name,exchange,previousClose,i} = symbol;
  const bar = series[Math.floor(seconds/5)];
  const change = round(bar.price-previousClose);
  const volumeLots = 30+Math.floor(seconds*(3.7-i/6));
  return {code,name,exchange,previousClose,industry:sampleIndustries[i],...bar,open:series[0].price,change,changePct:round(change*100/previousClose),
    volumeLots,unitLots:1+i,turnoverPct:round(volumeLots/15000),source:"合成行情",sourceKind:"realtime",
    priceOrigin:"mis-z",priceStale:false,asOf:new Date(OPEN+seconds*1000).toISOString()};
}

// Use the same completed daily bars for all three timeframes.
export function chart(symbol,period) {
  const {code,name,previousClose,tick,i} = symbol;
  const bars = new Map();
  let previous = previousClose;
  for (let d=2800; d>=3; d--) {
    const day = new Date(OPEN-d*86400000);
    const weekday = day.getUTCDay();
    if (!weekday || weekday===6) continue;
    const date = day.toISOString().slice(0,10);
    const key = period==="month" ? date.slice(0,7) : period==="week" ? +day-weekday*86400000 : date;
    const price = previousClose*(1+0.06*Math.sin(d/18+i)+0.022*Math.cos(d/4)+0.009*Math.sin(d*7+i));
    const close = d===3 ? previousClose : round(Math.round(price/tick)*tick);
    const bar = bars.get(key) || {open:previous,high:previous,low:previous,volumeLots:0};
    bar.date = date.replaceAll("-","/");
    bar.close = close;
    bar.high = Math.max(bar.high,round(Math.max(previous,close)+tick));
    bar.low = Math.min(bar.low,round(Math.min(previous,close)-tick));
    bar.volumeLots += Math.round(15000+8000*Math.sin(d*3+i));
    bars.set(key,bar);
    previous = close;
  }
  const rows = [...bars.values()];
  let fast = rows[0].close, slow = fast, dea = 0;
  rows.forEach((bar,j) => {
    const ma = n => j+1<n ? null : rows.slice(j+1-n,j+1).reduce((a,b)=>a+b.close,0)/n;
    fast += (bar.close-fast)*2/13;
    slow += (bar.close-slow)*2/27;
    const dif = fast-slow;
    dea += (dif-dea)/5;
    Object.assign(bar,{maShort:ma(5),maMid:ma(20),macd:{dif,dea,histogram:dif-dea}});
  });
  return {ok:true,code,name,period,source:"合成歷史資料",candles:rows.slice(-180),signals:{suppressed:true},corporateActions:{alert:false,notes:[]}};
}

export function ledger(records) {
  const positions = new Map(), realized = [];
  for (const r of [...records].sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt))) {
    const h = positions.get(r.code) || {code:r.code,shares:0,cost:0};
    const fee = Number(r.feeAmountTwd??r.fee)||0, tax = Number(r.taxAmountTwd??r.tax)||0;
    if (r.side==="buy") {
      h.shares += r.shares;
      h.cost += r.price*r.shares+fee;
    } else if (r.side==="sell" && h.shares>=r.shares) {
      const avgCost = h.cost/h.shares;
      const pnl = (r.price-avgCost)*r.shares-fee-tax;
      realized.unshift({...r,sellPrice:r.price,avgCost,pnl,pnlPct:pnl*100/(avgCost*r.shares)});
      h.shares -= r.shares;
      h.cost -= avgCost*r.shares;
    } else return {ok:false,error:"重播只支援模擬買賣，賣出股數不可超過庫存"};
    h.avgCost = h.shares ? h.cost/h.shares : 0;
    positions.set(r.code,h);
  }
  const holdings = [...positions.values()].filter(h=>h.shares);
  return {ok:true,holdings,realized,totals:{cost:holdings.reduce((sum,h)=>sum+h.cost,0),realizedPnl:realized.reduce((sum,r)=>sum+r.pnl,0)}};
}
