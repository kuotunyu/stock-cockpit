// 官方交易日證據與休市排程。預定開市日不代表已取得正式交易紀錄。
import {
  toCompactDate, addMonthsCompact, addDaysCompact,
} from "./date-utils.mjs";

// 僅供相鄰日價格跳空的推估使用，不能替代官方交易日證據。
const HEURISTIC_MAX_GAP_DAYS = 14;

function isValidCompactCalendarDate(value) {
  const compact = String(value || "");
  if (!/^\d{8}$/.test(compact)) return false;
  const year = Number(compact.slice(0, 4));
  const month = Number(compact.slice(4, 6));
  const day = Number(compact.slice(6, 8));
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function compactDaysDiff(fromCompact, toCompactStr) {
  const a = toCompactDate(fromCompact), b = toCompactDate(toCompactStr);
  if (!a || !b) return null;
  const da = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(4, 6)) - 1, Number(a.slice(6, 8)));
  const db = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(4, 6)) - 1, Number(b.slice(6, 8)));
  return Math.round((db - da) / 86400000);
}

function isCalendarOpenOverride(row) {
  return /開始交易|最後交易日/.test(`${row?.name || ""}${row?.description || ""}`);
}

function nextScheduledTradingDate(signalDate, holidayRows = []) {
  const signal = toCompactDate(signalDate);
  if (!signal) return "";
  const openOverrides = new Set(holidayRows.filter(isCalendarOpenOverride).map((row) => toCompactDate(row.date)));
  const closures = new Set(holidayRows.filter((row) => !isCalendarOpenOverride(row)).map((row) => toCompactDate(row.date)));
  let day = signal;
  for (let offset = 0; offset < 60; offset += 1) {
    day = addDaysCompact(day, 1);
    const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    if (openOverrides.has(day) || (!weekend && !closures.has(day))) return day;
  }
  return "";
}

// 原月份來源章只證明取得時已覆蓋的期間；快取刷新／last-good不延伸此上界。
const CALENDAR_EVIDENCE_POLICY_VERSION = 'official-session-interval-v1';
function officialCalendarCoversInterval(calendar, from, through) {
  if (!isValidCompactCalendarDate(from) || !isValidCompactCalendarDate(through) || through < from) return false;
  for (let month=from.slice(0,6);month<=through.slice(0,6);month=addMonthsCompact(month+'01',1).slice(0,6)) {
    const proof=calendar?.monthEvidence?.[month];
    const end=month===through.slice(0,6)?through:addDaysCompact(addMonthsCompact(month+'01',1),-1);
    if (!calendar.coveredMonths?.includes(month) || !proof || proof.source!=='TWSE FMTQIK'
      || !Number.isFinite(Date.parse(proof.requestedAt)) || !Number.isFinite(Date.parse(proof.observedAt))
      || Date.parse(proof.observedAt)<Date.parse(proof.requestedAt) || proof.coveredFrom!==month+'01'
      || !isValidCompactCalendarDate(proof.coveredThrough) || proof.coveredThrough<end) return false;
  }
  return true;
}
// 僅 adapter 拒絕空／非法來源日期；通用 toCompactDate 的省略值語意仍保留。
function officialSourceDate(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const date = toCompactDate(value);
  return isValidCompactCalendarDate(date) ? date : '';
}
function officialSessionCandidates(rows) {
  return rows.filter(row=>['TWSE STOCK_DAY','TPEx tradingStock','TWSE OpenAPI','TPEx OpenAPI'].includes(row?.source)
    && [row.open,row.high,row.low,row.price??row.close].every(value=>Number.isFinite(value)&&value>0))
    .map(row=>({date:officialSourceDate(row.rawDate||row.date||row.asOf),source:row.source,status:'ok'}))
    .filter(row=>row.date);
}
// 預定日顯示可用schedule；歷史結算不得把min/max、任意candidateDays或共識當缺日證據。
function resolveNextTradingDate(signalDate, calendar = {}) {
  const {tradingDays=[],holidayRows=[],verifiedOfficialDays=[],requireObservedSessions=false}=calendar;
  const signal=toCompactDate(signalDate);
  if(!signal)return {date:'',source:'',scheduledDate:''};
  const scheduledDate=nextScheduledTradingDate(signal,holidayRows);
  const official=unique(tradingDays.map(toCompactDate).filter(isValidCompactCalendarDate)).sort();
  const officialNext=official.find(day=>day>signal)||'';
  const intervalFrom=addDaysCompact(signal,1);
  const covered=officialNext && officialCalendarCoversInterval(calendar,intervalFrom,officialNext);
  const verified=verifiedOfficialDays.filter(row=>row.status==='ok' && isValidCompactCalendarDate(row.date)
    && ['TWSE STOCK_DAY','TPEx tradingStock','TWSE OpenAPI','TPEx OpenAPI','TWSE/TPEx official daily close','TWSE MIS official intraday'].includes(row.source));
  const earlierPrice=verified.some(row=>row.date>signal && row.date<officialNext);
  if(!earlierPrice && (covered || (officialNext===scheduledDate && !calendar.monthEvidence)))return {date:officialNext,source:'TWSE FMTQIK',scheduledDate};
  const exact=verified.find(row=>row.date===scheduledDate);
  const earlierKnown=(officialNext && officialNext<scheduledDate)||verified.some(row=>row.date>signal && row.date<scheduledDate);
  if(exact && !earlierKnown && (!calendar.monthEvidence || officialCalendarCoversInterval(calendar,intervalFrom,scheduledDate)))
    return {date:scheduledDate,source:exact.source,scheduledDate};
  return {date:requireObservedSessions?'':scheduledDate,source:requireObservedSessions?'':'TWSE holiday schedule',scheduledDate,
    ...(requireObservedSessions?{reason:'calendar-coverage-unknown'}:{})};
}

function unique(values) {
  return [...new Set(values.filter((value) => value !== undefined && value !== null && value !== ""))];
}

export {
  HEURISTIC_MAX_GAP_DAYS,
  isValidCompactCalendarDate, unique, compactDaysDiff, isCalendarOpenOverride, nextScheduledTradingDate,
  CALENDAR_EVIDENCE_POLICY_VERSION, officialCalendarCoversInterval, officialSourceDate,
  officialSessionCandidates, resolveNextTradingDate,
};
