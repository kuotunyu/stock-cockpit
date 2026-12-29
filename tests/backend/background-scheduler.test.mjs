import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createBackgroundTasks } from "../../background-tasks.mjs";
import { createCloseScheduler, SCHEDULER_INTERVAL_MS } from "../../close-scheduler.mjs";
import { createVerificationJobs } from "../../verification-jobs.mjs";
import { toTaipeiCompactDate } from "../../date-utils.mjs";

function background() {
  return createBackgroundTasks({
    persistence: { pendingCount: 0, pendingWrites: () => [] },
    currentDbLoad: () => null, dividendWrites: () => Promise.resolve(), pendingDividendWrites: () => 0,
  });
}

test("慢速收盤跨越下一輪只跑一次，停止後排空包含衍生工作", async () => {
  const tasks = background();
  const scan = Promise.withResolvers();
  const write = Promise.withResolvers();
  const initial = { unref() {} }, recurring = { unref() {} };
  let ready = false, calls = 0, cleared = 0;
  const scheduler = createCloseScheduler({
    timers: {
      setTimeout(fn, ms) { assert.equal(ms, 5000); initial.tick = fn; return initial; },
      setInterval(fn, ms) { assert.equal(ms, SCHEDULER_INTERVAL_MS); recurring.tick = fn; return recurring; },
      clearTimeout(id) { assert.equal(id, initial); cleared++; },
      clearInterval(id) { assert.equal(id, recurring); cleared++; },
    },
    canRun: () => ready, trackBackgroundTask: tasks.trackBackgroundTask,
    queueVerificationBenchmark() {}, cachedHolidayRows: () => [], loadDb: async () => ({}),
    getReferenceData() {
      const asOf = toTaipeiCompactDate();
      return { coverageComplete: true, markets: { twse: { asOf }, tpex: { asOf } } };
    },
    async buildOvernightSignals() {
      calls++;
      await scan.promise;
      tasks.trackBackgroundTask(write.promise);
    },
    async buildSwingBoard() {},
  });
  assert.equal(scheduler.startCloseScheduler(), recurring);
  assert.equal(scheduler.startCloseScheduler(), null);
  initial.tick();
  assert.equal(tasks.pendingPersistenceCount(), 0);
  ready = true;
  recurring.tick();
  await nextTurn();
  recurring.tick();
  assert.equal(tasks.pendingPersistenceCount(), 1);
  scheduler.stopCloseScheduler();
  scheduler.stopCloseScheduler();
  assert.equal(cleared, 2);
  let done = false;
  const drain = tasks.flushPersistence().then(() => { done = true; });
  await nextTurn();
  assert.equal(done, false);
  scan.resolve();
  await nextTurn();
  assert.equal(done, false);
  write.resolve();
  await drain;
  recurring.tick();
  await nextTurn();
  assert.equal(calls, 1);
  assert.equal(tasks.pendingPersistenceCount(), 0);
});

test("並行呼叫共用失敗結果，只累計一次退避", async () => {
  const scheduler = createCloseScheduler({ cachedHolidayRows: () => [] });
  const deps = {
    now: new Date("2026-09-07T15:00:00+08:00"), loadDb: async () => ({}),
    getReferenceData() { throw new Error("offline"); },
  };
  const run = scheduler.runScheduledCloseTasks(deps);
  assert.equal(run, scheduler.runScheduledCloseTasks(deps));
  await assert.rejects(run, /offline/);
  assert.equal(scheduler.schedulerStatus("20260907").failures, 1);
  assert.equal((await scheduler.runScheduledCloseTasks(deps)).skipped, "backoff");
});

test("驗證批次共用進行中的工作，關機後拒絕新工作", async () => {
  const tasks = background();
  const gate = Promise.withResolvers();
  let stopping = false;
  const jobs = createVerificationJobs({
    isStopping: () => stopping, loadDb: () => gate.promise,
    authoritativeBenchmarkCaptures: () => [], trackBackgroundTask: tasks.trackBackgroundTask,
  });
  const first = jobs.queueVerificationBenchmark();
  assert.equal(jobs.queueVerificationBenchmark(), first);
  await nextTurn();
  stopping = true;
  assert.equal(jobs.queueVerificationBenchmark(), null);
  assert.equal((await jobs.runVerificationBenchmarkBatch()).status, "stopped");
  gate.resolve({});
  assert.equal((await first).status, "idle");
  await tasks.flushPersistence();
  assert.equal(tasks.pendingPersistenceCount(), 0);
});

test("排空回報工作失敗，後續排空不重報", async () => {
  const tasks = background();
  const error = new Error("offline");
  tasks.trackBackgroundTask(Promise.reject(error));
  await assert.rejects(tasks.flushPersistence(), e => e instanceof AggregateError && e.errors[0] === error);
  await tasks.flushPersistence();
});
