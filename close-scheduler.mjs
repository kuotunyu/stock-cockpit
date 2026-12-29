import { toTaipeiCompactDate, toCompactDate, compactToSlashDate } from "./date-utils.mjs";
import { currentVerificationIdentity, verificationPublicationKey } from "./verification-policy.mjs";
import { hasFormalCapture, closeTasksDue } from "./close-policy.mjs";

// ===== 收盤後排程 =====
// 以前整支 server 沒有任何 setInterval：隔日沖快照、波段快照、驗證推進全靠有人開 App。
// 後果有三：成績單的「有紀錄日」與使用者行為相關（大跌日沒人開就不進分母）；朋友第一次 clone
// 每個畫面都要等 10~60 秒冷計算；README 說的「每日收盤後自動凍結」其實是「有人開頁時」。
// 這裡每 10 分鐘看一次：交易日、兩市場整批收盤都是今天且對齊、今天還沒落盤 → 跑一次。
// 全部走既有的 builder（快照落盤邏輯不變），失敗只 warn、下一輪重試；SCHEDULER=off 可關。
export const SCHEDULER_INTERVAL_MS = 10 * 60 * 1000;
// 失敗退避：先等 10、20 分鐘，第三次失敗後當天停跑。以前 throw 就每 10 分鐘無退避重跑整個掃描，
// 上游正在限流你的時候這正是最不該做的事。
export const SCHEDULER_MAX_FAILURES_PER_DAY = 3;

export function createCloseScheduler({
  cachedHolidayRows, compareVerificationAttempts, recordCaptureAttempt, commitDbMutation,
  skipDbMutation, loadDb, getReferenceData, buildOvernightSignals, advanceSwingVerification,
  buildSwingBoard, queueVerificationBenchmark, trackBackgroundTask, canRun, schedulerDisabled,
  suppressTimers, timers = globalThis,
}) {
  let closeSchedulerTimer = null;
  let closeSchedulerBootstrapTimer = null;
  let lastScheduledRunDay = "";
  let schedulerFailures = 0;
  let schedulerRetryAt = 0;
  let schedulerFailureDay = "";

  function schedulerStatus(today) {
    return {
      enabled: !schedulerDisabled, running: Boolean(closeSchedulerTimer),
      failures: schedulerFailures, failureDay: schedulerFailureDay || null,
      retryAt: schedulerRetryAt ? new Date(schedulerRetryAt).toISOString() : null,
      dailyLimitReached: schedulerFailureDay === today && schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY,
      lastRunDay: lastScheduledRunDay || null,
    };
  }

  function closeSchedulerStateForTest() {
    return { lastRunDay: lastScheduledRunDay, failures: schedulerFailures, retryAt: schedulerRetryAt, failureDay: schedulerFailureDay };
  }
  function resetCloseSchedulerStateForTest() {
    lastScheduledRunDay = "";
    schedulerFailures = 0;
    schedulerRetryAt = 0;
    schedulerFailureDay = "";
  }

  // 計時器與手動觸發共用正在進行的收盤作業。注入 lastRunDay 的獨立試算不改變排程狀態。
  let activeRun = null;
  function runScheduledCloseTasks(deps = {}) {
    if (deps.lastRunDay !== undefined) return runOnce(deps);
    if (activeRun) return activeRun;
    const task = Promise.resolve().then(() => runOnce(deps)).finally(() => {
      if (activeRun === task) activeRun = null;
    });
    activeRun = task;
    return task;
  }

  // 編排：deps 可注入（測試用）；正式路徑用模組內的 builder。
  // deps.lastRunDay 沒給才使用／更新模組狀態（已跑日、失敗計數、退避）；給了就是純函式模式。
  async function runOnce(deps = {}) {
    // 先排獨立固定期間工作，不能被「今天採集完成」或原價格驗證無pending阻斷。
    if (deps.queueVerificationBenchmark) deps.queueVerificationBenchmark();
    else if (!deps.loadDb) queueVerificationBenchmark();
    const now = deps.now || new Date();
    const today = toTaipeiCompactDate(now);
    const useModuleState = deps.lastRunDay === undefined;
    if (useModuleState) {
      if (schedulerFailureDay && schedulerFailureDay !== today) {
        schedulerFailures = 0;
        schedulerRetryAt = 0;
        schedulerFailureDay = "";
      }
      if (schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY) return { ran: [], skipped: "daily-cap", persisted: false };
      if (now.getTime() < schedulerRetryAt) return { ran: [], skipped: "backoff", persisted: false };
    }
    const lastRunDay = useModuleState ? lastScheduledRunDay : deps.lastRunDay;
    // 補採前一個排定交易日要靠日曆判斷「前一個」是哪天；日曆沒快取就只用週末規則（連假隔天可能不補，收盤後照常跑今天）。
    const holidayRows = deps.holidayRows || cachedHolidayRows();
    // 這一輪實際在採的收盤日：今天，或補採時的前一個排定交易日。reference／DB 階段失敗記在今天。
    let tradeDate = today;
    const loadDbFn = deps.loadDb || loadDb;
    const saveAttempt = deps.recordCaptureAttempt || (deps.loadDb ? async () => {} : async (strategy, day, evidence) =>
      commitDbMutation(db => recordCaptureAttempt(db, strategy, day, evidence) ? true : skipDbMutation(false)));
    const captureStatusFor = (db, absent = 'incomplete', day = today) => Object.fromEntries(['overnight','swing'].map(strategy => {
      const key = verificationPublicationKey(strategy, day, currentVerificationIdentity(strategy).selectionVersion);
      const id = db.verificationPublications?.current?.[key];
      if (id) return [strategy, db.verificationCaptures?.[id]?.status || 'legacy-unknown'];
      const manifest = Object.values(db.verificationCaptures || {}).filter(item => item.strategy === strategy
        && toCompactDate(item.tradeDate) === day && item.canonical && item.status !== 'not-captured').sort(compareVerificationAttempts)[0];
      return [strategy, manifest?.status || absent];
    }));
    let activePhase = { stage: 'reference', strategy: null };
    try {
      const reference = await (deps.getReferenceData || getReferenceData)();
      activePhase = null;
      const db = await loadDbFn();
      const decision = closeTasksDue({ today, reference, db, lastRunDay, holidayRows });
      if (decision.tradeDate) tradeDate = decision.tradeDate;
      const ran = [];
      if (!decision.due) {
        if (decision.reason === 'reference-not-today') {
          await saveAttempt(null, today, { stage: 'reference', status: 'incomplete', reason: decision.reason,
            coverage: { complete: Boolean(reference.coverageComplete), markets: reference.markets || {} }, attemptedAt: now.toISOString() });
        }
        if (useModuleState) {
          schedulerFailures = 0;
          schedulerRetryAt = 0;
        }
        return { ran, skipped: decision.reason, persisted: false,
          ...(decision.reason === 'reference-not-today' ? { captureStatus: captureStatusFor(db, 'not-captured'),
            inputStatus: { stage: 'reference', status: 'incomplete', reason: decision.reason } } : {}) };
      }
      if (decision.needOvernight) {
        activePhase = { stage: 'capture', strategy: 'overnight' };
        await (deps.buildOvernightSignals || buildOvernightSignals)({ persistSnapshot: true });
        activePhase = null;
        ran.push("overnight");
      }
      if (decision.needSwing) {
        // buildSwingBoard 內部會先 advanceSwingVerification 再掃描落快照。
        activePhase = { stage: 'capture', strategy: 'swing' };
        await (deps.buildSwingBoard || buildSwingBoard)({});
        activePhase = null;
        ran.push("swing");
      } else {
        // closeTasksDue 已要求兩市場整批收盤對齊在 tradeDate，收盤日就是它（不需要再算眾數）。
        await (deps.advanceSwingVerification || advanceSwingVerification)(reference, tradeDate);
        ran.push("advance");
      }
      // 跑完再看一次 DB：builder 在歷史覆蓋不足時只回 provisional、絕不落盤，這種日子不可標記「已跑」，
      // 否則 README 說的「每日收盤後自動凍結」會靜默失敗、當天不再重試。
      const afterDb = await loadDbFn();
      const persisted = ['overnight', 'swing'].every(strategy => hasFormalCapture(afterDb, strategy, tradeDate));
      if (useModuleState) {
        // 補採記的是被補的那個收盤日（09/17 早上補 09/16 → 09/16），今天收盤後照常再跑今天。
        if (persisted) lastScheduledRunDay = tradeDate;
        schedulerFailures = 0;
        schedulerRetryAt = 0;
      }
      return { ran, skipped: "", persisted, tradeDate, captureStatus: captureStatusFor(afterDb, 'incomplete', tradeDate) };
    } catch (error) {
      // 只記真正失敗的階段；未開始／已完成的策略、DB讀取及獨立驗證推進都不是採集失敗。
      if (activePhase) await saveAttempt(activePhase.strategy, tradeDate,
        { stage: activePhase.stage, status: 'failed', reason: error?.code || 'capture-source-unavailable', attemptedAt: now.toISOString() }).catch(() => {});
      if (useModuleState) {
        schedulerFailures += 1;
        schedulerFailureDay = today;
        schedulerRetryAt = now.getTime() + SCHEDULER_INTERVAL_MS * 2 ** (schedulerFailures - 1);
      }
      throw error;
    }
  }

  function startCloseScheduler() {
    // 測試行程（import 模式、node --test 的子行程、spawn 真入口的整合測試）一律不啟動：
    // 排程會真的打官方 API，測試必須離線。NODE_TEST_CONTEXT 由 node --test 設定並被 spawn 繼承。
    if (schedulerDisabled || suppressTimers || closeSchedulerTimer) return null;
    const tick = () => {
      // 關機中或尚未 ready 不跑：lease 釋放後再寫 DB 正是 writer lease 要擋的雙 writer。
      if (!closeSchedulerTimer || !canRun() || activeRun) return;
      const work = runScheduledCloseTasks().then((result) => {
        if (!result?.ran?.length) return;
        const label = { overnight: "隔日沖", swing: "波段", advance: "推進波段驗證" };
        console.log(`[Stock1] 收盤排程 ${compactToSlashDate(result.tradeDate)}${result.tradeDate !== toTaipeiCompactDate() ? "（補採前一交易日）" : ""}：${result.ran.map(item => label[item] || item).join("、")}${result.persisted ? "，正式快照已落盤" : "，尚未落盤（下一輪再試）"}`);
      }).catch((error) => {
        console.warn(`[Stock1] 收盤排程這一輪失敗（第 ${schedulerFailures} 次，${schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY ? "今天不再重試" : `${Math.round((schedulerRetryAt - Date.now()) / 60000)} 分鐘後重試`}）：`, error?.message || error);
      });
      trackBackgroundTask(work, "收盤排程");
    };
    closeSchedulerTimer = timers.setInterval(tick, SCHEDULER_INTERVAL_MS);
    closeSchedulerTimer.unref();
    // 啟動後 5 秒先跑一次：收盤後才開機的日子不用等 10 分鐘。handle 要留著，關機時一起清。
    closeSchedulerBootstrapTimer = timers.setTimeout(tick, 5000);
    closeSchedulerBootstrapTimer.unref();
    return closeSchedulerTimer;
  }

  function stopCloseScheduler() {
    if (closeSchedulerTimer) timers.clearInterval(closeSchedulerTimer);
    if (closeSchedulerBootstrapTimer) timers.clearTimeout(closeSchedulerBootstrapTimer);
    closeSchedulerTimer = null;
    closeSchedulerBootstrapTimer = null;
  }

  return {
    closeSchedulerStateForTest, resetCloseSchedulerStateForTest, runScheduledCloseTasks,
    startCloseScheduler, stopCloseScheduler, schedulerStatus
  };
}
