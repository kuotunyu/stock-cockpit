import { ledger } from "../../replay/model.mjs";

// 截圖與瀏覽器測試共用合成帳本。重播訪客的帳本仍從空白開始。
export function portfolioSample() {
  const records = [
    ["2330",100,1150,98], ["2317",500,206,88], ["2454",50,1340,57],
    ["2308",50,820,35], ["2881",300,82,21], ["2317",100,212,20,64],
  ].map(([code,shares,price,fee,tax=0],i) => ({
    code,shares,price,fee,tax,feeAmountTwd:fee,taxAmountTwd:tax,
    id:"sample-"+i,date:"202608"+(24+Math.min(i,4)),tradeDate:"202608"+(24+Math.min(i,4)),
    createdAt:new Date(Date.UTC(2026,7,24+Math.min(i,4),1,i)).toISOString(),
    side:tax ? "sell" : "buy", feeSource:"estimated", taxSource:"estimated",
    instrumentType:"stock",exchange:"TWSE"
  }));
  return {records,portfolio:ledger(records)};
}
