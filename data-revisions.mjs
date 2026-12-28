
// 自選股/到價提醒/交易紀錄都是「整包 PUT」：兩個分頁同時開，後寫的會把先寫的整包蓋掉
// （交易紀錄被蓋掉＝記的帳直接消失）。每份資料掛一個遞增 rev，PUT 帶舊 rev → 409 請客戶端先同步。
export function getDataRev(db, userId, key) {
  return db.dataRevs?.[userId]?.[key] || 0;
}

export function bumpDataRev(db, userId, key) {
  db.dataRevs ||= {};
  db.dataRevs[userId] ||= {};
  db.dataRevs[userId][key] = (db.dataRevs[userId][key] || 0) + 1;
  return db.dataRevs[userId][key];
}

export function getSharedRev(db, key) {
  return db.sharedRevs?.[key] || 0;
}

export function bumpSharedRev(db, key) {
  db.sharedRevs ||= {};
  db.sharedRevs[key] = (db.sharedRevs[key] || 0) + 1;
  return db.sharedRevs[key];
}

export function currentPersonalRevisions(db, userId) {
  return {
    watchLists: getDataRev(db, userId, "watchLists"),
    alerts: getDataRev(db, userId, "alerts"),
    trades: getDataRev(db, userId, "trades"),
    tradePlans: getDataRev(db, userId, "tradePlans"),
  };
}

export function samePersonalRevisions(left, right) {
  return ["watchLists", "alerts", "trades", "tradePlans"].every((key) => Number(left?.[key]) === Number(right?.[key]));
}
