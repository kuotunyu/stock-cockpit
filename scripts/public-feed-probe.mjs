// 固定公開標的，獨立程序執行，不啟動看盤服務或讀取自選股。
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { fetchJson } from "../upstream-json.mjs";
import { parsePositivePrice, misRowTime } from "../quote-quality.mjs";
import { toTaipeiCompactDate } from "../date-utils.mjs";

const targets = [["2330","tse","TW"],["5347","otc","TWO"]];

export function classify(source, data, code, received) {
  const [,market,suffix] = targets.find(t => t[0] === code);
  let at;
  if (source === "mis") {
    if (String(data?.rtcode) !== "0000" || !Array.isArray(data?.msgArray)) return {status:"invalid"};
    const row = data.msgArray.find(r => r?.c === code && r.ex === market);
    if (!row) return {status:"missing"};
    if (!parsePositivePrice(row.z)) return {status:"no-trade"};
    at = misRowTime(row);
  } else {
    const meta = data?.chart?.result?.[0]?.meta;
    if (data?.chart?.error || meta?.symbol !== code + "." + suffix) return {status:"invalid"};
    if (!parsePositivePrice(meta.regularMarketPrice)) return {status:"no-trade"};
    at = meta.regularMarketTime * 1000;
  }
  if (!Number.isSafeInteger(at) || at <= 0 || !Number.isFinite(new Date(at).getTime())) return {status:"no-time"};
  const ageMs = received - at;
  const status = toTaipeiCompactDate(at) !== toTaipeiCompactDate(received) ? "other-day"
    : ageMs < -2000 ? "ahead" : "observed";
  return {status, quoteAt:new Date(at).toISOString(), ageMs};
}

export function summarize(rounds) {
  const summary = [];
  for (const source of ["mis","yahoo"]) for (const [code] of targets) {
    const rows = rounds.flat().filter(r => r.source === source && Object.hasOwn(r.values,code));
    const observations = rows.map(r=>r.values[code]).filter(v=>v.status === "observed");
    const median = list => {
      list.sort((a,b)=>a-b);
      const i = Math.floor(list.length/2);
      return !list.length ? null : list.length%2 ? list[i] : (list[i-1]+list[i])/2;
    };
    summary.push({source,code,attempts:rows.length, observed:observations.length,
      distinctTimes:new Set(observations.map(v=>v.quoteAt)).size,
      medianResponseMs:median(rows.filter(r=>!r.error).map(r=>r.durationMs)),
      medianAgeMs:median(observations.map(v=>v.ageMs))});
  }
  return summary;
}

async function probe(source, targetsForRequest) {
  const mis = source === "mis";
  const [[code,,suffix]] = targetsForRequest;
  const channels = targetsForRequest.map(([c,m])=>m+"_"+c+".tw").join("|");
  const url = mis ? "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch="+encodeURIComponent(channels)+"&json=1&delay=0&_="+Date.now()
    : "https://query1.finance.yahoo.com/v8/finance/chart/"+code+"."+suffix+"?range=1d&interval=1d";
  const start = performance.now();
  let data, error;
  try {
    data = await fetchJson(url, {timeoutMs:8000,headers:mis ? {referer:"https://mis.twse.com.tw/stock/index.jsp"} : {"user-agent":"Mozilla/5.0"}});
  } catch (e) {
    error = e.message.match(/^\d{3}/)?.[0] || (e.cause?.name === "TimeoutError" ? "timeout" : "unavailable");
  }
  const received = Date.now();
  return {source, receivedAt:new Date(received).toISOString(),durationMs:Math.round(performance.now()-start),error,
    values:Object.fromEntries(targetsForRequest.map(([c])=>[c,error ? {status:"failed"} : classify(source,data,c,received)]))};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const count = Number(process.argv[2] ?? 6);
  if (!Number.isInteger(count) || count<1 || count>60) throw Error("請輸入 1 至 60 輪");
  const rounds = [];
  const startedAt = new Date().toISOString();
  for (let i=0;i<count;i++) {
    if (i) await sleep(30000);
    const round = await Promise.all([probe("mis",targets),...targets.map(t=>probe("yahoo",[t]))]);
    rounds.push(round);
    if (round.some(r=>["401","403","429"].includes(r.error))) break;
  }
  console.log(JSON.stringify({startedAt,requestedRounds:count,intervalAfterResponseMs:30000,summary:summarize(rounds),rounds},null,2));
}
