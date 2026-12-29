import { mapLimit } from "./request-scheduler.mjs";
import { unique } from "./verification-calendar.mjs";
import { cloneJson } from "./verification-metrics.mjs";
import { prepareCompletedBenchmark, readCaptureCandidates } from "./verification-evidence.mjs";
import { toTaipeiCompactDate, toCompactDate, addMonthsCompact, addDaysCompact } from "./date-utils.mjs";
import { stableJson } from "./stable-json.mjs";

// 一輪一cohort、四檔、最多三月份。Calendar 3 + action 3 + price 4×3×2(含retry) <= 30來源呼叫。
// 沿用已有月cache/single-flight；完成的逐檔證據存DB，不因LRU淘汰或日後來源修訂而重抓。
const BENCHMARK_RETRY_MS = 10 * 60 * 1000;

export function createVerificationJobs({
  isStopping, fetchStockHistoryMonth, corporateActionResultMonthState, twseHoldingDateCovered,
  loadCorporateActionResultMonth, corporateActionResultFor, fixedBenchmarkSpec,
  benchmarkModelKey, benchmarkPeriod, buildFixedHorizonObservation, buildMatchedBenchmark,
  authoritativeBenchmarkCaptures, benchmarkMemoKey, commitDbMutation, skipDbMutation, loadDb,
  loadFundamentalsHistory, getSwingHistoricalCalendar, trackBackgroundTask
}) {
  let verificationBenchmarkFlight = null;
  function queueVerificationBenchmark() {
    if (isStopping()) return null;
    if (verificationBenchmarkFlight) return verificationBenchmarkFlight;
    const task = Promise.resolve().then(()=>runVerificationBenchmarkBatch());
    verificationBenchmarkFlight = trackBackgroundTask(task,'固定期間候選池觀察');
    void task.finally(()=>{if(verificationBenchmarkFlight===task)verificationBenchmarkFlight=null;}).catch(()=>{});
    return task;
  }

  async function runVerificationBenchmarkBatch() {
    if (isStopping()) return {status:'stopped'};
    const db = await loadDb(), now = Date.now();
    const store = db.verificationBenchmarks || {memos:{},cursor:''};
    const work = authoritativeBenchmarkCaptures(db).map(capture=>({capture,key:benchmarkMemoKey(capture)}))
      .filter(({key})=>store.memos?.[key]?.status !== 'complete' && !(store.memos?.[key]?.retryAt > now));
    if (!work.length) return {status:'idle'};
    const after = work.findIndex(item=>item.key === store.cursor);
    const {capture,key} = work[(after+1) % work.length];
    const spec = fixedBenchmarkSpec(capture.strategy);
    const prior = store.memos?.[key];
    const memo = cloneJson(prior || {captureId:capture.captureId,inputFingerprint:capture.inputFingerprint,
      modelKey:benchmarkModelKey(capture,spec),benchmarkSpec:spec,capture:cloneJson(capture),observations:[],cursor:0,status:'pending'});
    // 完成的calendar及capture證據也不會在後續批次被來源修訂替换。
    const frozen = memo.capture;
    const from = toCompactDate(frozen.tradeDate || '');
    const at = new Date(now), taipei = new Date(now+8*60*60*1000);
    const today = toTaipeiCompactDate(at);
    const closedThrough = taipei.getUTCHours()*60+taipei.getUTCMinutes() >= 13*60+35 ? today : addDaysCompact(today,-1);
    let attempted = 0;
    try {
      if (!memo.calendar) {
        const tradingDays=[],coveredMonths=[],monthEvidence={};
        for(let i=0;i<3;i++) {
          const month=addMonthsCompact(from,i).slice(0,6);
          if(month>closedThrough.slice(0,6))break;
          const evidence=await getSwingHistoricalCalendar(month+'01',month+'01',{includeSourceEvidence:true});
          coveredMonths.push(month);tradingDays.push(...evidence.tradingDays.filter(day=>day<=closedThrough));
          Object.assign(monthEvidence,evidence.monthEvidence);
          const sourceThrough=Object.values(monthEvidence).map(row=>row.coveredThrough).filter(Boolean).sort().at(-1) || '';
          const calendar={tradingDays:unique(tradingDays).sort(),coveredMonths:[...coveredMonths],monthEvidence:cloneJson(monthEvidence),
            through:sourceThrough<closedThrough?sourceThrough:closedThrough,source:spec.calendarVersion,computedAt:at.toISOString()};
          memo.calendarAttempt=calendar;
          if(benchmarkPeriod(frozen,calendar,spec)){memo.calendar=calendar;break;}
        }
        if(!memo.calendar) throw new Error('official-session-horizon-unavailable');
      }
      const period=benchmarkPeriod(frozen,memo.calendar,spec);
      const months=[];
      for(let month=period.entryDate.slice(0,6);month<=period.exitDate.slice(0,6);month=addMonthsCompact(month+'01',1).slice(0,6))months.push(month);
      const candidates=readCaptureCandidates(frozen)||[];
      const jobs=[];
      for(let walked=0;walked<candidates.length && jobs.length<4;walked++) {
        const index=(memo.cursor+walked)%candidates.length,candidate=candidates[index];
        if(!memo.observations.some(row=>row.code===candidate.code && row.exchange===candidate.exchange && row.status==='complete'))jobs.push({candidate,index});
      }
      if(jobs.some(({candidate})=>candidate.exchange==='TWSE')) {
        await loadFundamentalsHistory(); // 本機讀取；不啟動最新基本面或其他全市場來源。
        for(const month of months)await loadCorporateActionResultMonth(month);
      }
      const outputs=await mapLimit(jobs,2,async({candidate,index})=>{
        attempted++;
        try {
          const rows=[];
          for(const month of months)rows.push(...await fetchStockHistoryMonth(candidate.code,candidate.exchange,month+'01','',{requireSourceSuccess:true}));
          const actionResults={};
          if(candidate.exchange==='TWSE')for(const date of memo.calendar.tradingDays.filter(date=>date>period.entryDate && date<=period.exitDate)) {
            const action=corporateActionResultFor(candidate.code,date);
            // 舊價格歸檔的sealed不證明原response沒有缺欄/重複；借既有完整章，不增加來源。
            if(action && twseHoldingDateCovered(date))actionResults[date]={...cloneJson(action),source:'TWSE-TWT49U',
              observedAt:corporateActionResultMonthState(date.slice(0,6))?.observedAt || null,
              coverage:cloneJson(corporateActionResultMonthState(date.slice(0,6))?.monetaryCoverage || null)};
          }
          return {index,observation:buildFixedHorizonObservation({capture:frozen,candidate,rows,calendar:memo.calendar,benchmarkSpec:spec,actionResults})};
        } catch {
          return {index,observation:{captureId:frozen.captureId,inputFingerprint:frozen.inputFingerprint,modelKey:memo.modelKey,
            code:candidate.code,exchange:candidate.exchange,horizon:spec.horizon,returnBasis:spec.returnBasis,period,
            status:'unavailable',returnPct:null,missingReasons:['official-price-source-unavailable']}};
        }
      });
      for(const {index,observation} of outputs) {
        memo.observations=memo.observations.filter(row=>!(row.code===observation.code && row.exchange===observation.exchange));
        memo.observations.push(observation);memo.cursor=(index+1)%candidates.length;
      }
      memo.result=buildMatchedBenchmark({capture:frozen,observations:memo.observations,benchmarkSpec:spec});
      const completed=memo.observations.filter(row=>row.status==='complete').length;
      memo.status=completed===candidates.length ? 'complete' : memo.observations.length===candidates.length ? 'unavailable' : 'pending';
      memo.reason=memo.status==='unavailable'?'pool-evidence-incomplete':null;
      memo.retryAt=memo.status==='unavailable'?now+BENCHMARK_RETRY_MS:0;
      if(memo.status==='complete')memo.completedAt=at.toISOString();
    } catch(error) {
      memo.status='pending';memo.reason=error.message==='official-session-horizon-unavailable'?error.message:'official-calendar-source-unavailable';
      memo.retryAt=now+BENCHMARK_RETRY_MS;
      memo.result=buildMatchedBenchmark({capture:frozen,observations:memo.observations,benchmarkSpec:spec});
    }
    memo.updatedAt=at.toISOString();
    const storedMemo=prepareCompletedBenchmark(memo);
    const committed = await commitDbMutation(draft=>{
      const current=authoritativeBenchmarkCaptures(draft).find(c=>benchmarkMemoKey(c)===key);
      if(!current || stableJson(draft.verificationBenchmarks?.memos?.[key] || null)!==stableJson(prior || null))return skipDbMutation(false);
      draft.verificationBenchmarks ||= {memos:{},cursor:''};
      draft.verificationBenchmarks.memos[key]=storedMemo;draft.verificationBenchmarks.cursor=key;
      return true;
    });
    return {status:committed ? memo.status : 'discarded',attempted,cursor:memo.cursor,key};
  }

  return { queueVerificationBenchmark, runVerificationBenchmarkBatch };
}
