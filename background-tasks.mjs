export function createBackgroundTasks({ persistence, currentDbLoad, dividendWrites, pendingDividendWrites }) {
  const backgroundTasks = new Map();

  function trackBackgroundTask(promise, label = "background task") {
    const task = Promise.resolve(promise);
    backgroundTasks.set(task, label);
    void task
      .catch((error) => console.warn(`[Stock1] ${label} 失敗：`, error?.message || error))
      .finally(() => backgroundTasks.delete(task));
    return task;
  }

  function persistenceStatus() {
    return {
      ...persistence.status,
      backgroundTasks: backgroundTasks.size,
      dividendTasks: pendingDividendWrites(),
      drainPending: Boolean(currentDbLoad()) || pendingPersistenceCount() > 0,
    };
  }

  // 只用來判斷是否排空。不同層可指向同一項工作，不可拿來顯示筆數。
  function pendingPersistenceCount() {
    return persistence.pendingCount
      + backgroundTasks.size
      + pendingDividendWrites();
  }

  async function flushPersistence() {
    // 等待期間可能有背景工作再排入下一個 atomic write，因此以「快照→等待→重驗」收斂。
    const failures = [];
    const observed = new Set();
    for (let pass = 0; pass < 24; pass += 1) {
      const dbLoadPromise = currentDbLoad();
      const pending = [
        ...(dbLoadPromise ? [dbLoadPromise] : []),
        ...persistence.pendingWrites(),
        dividendWrites(),
        ...backgroundTasks.keys(),
      ];
      const results = await Promise.allSettled(pending);
      results.forEach((result, index) => {
        if (result.status === "rejected" && !observed.has(pending[index])) {
          observed.add(pending[index]);
          failures.push(result.reason);
        }
      });
      await Promise.resolve();
      if (pendingPersistenceCount() === 0) {
        if (failures.length) throw new AggregateError(failures, "一或多個持久化工作失敗");
        return;
      }
    }
    throw new AggregateError(failures, "持久化工作未能在安全關機前排空");
  }

  return { persistenceStatus, trackBackgroundTask, pendingPersistenceCount, flushPersistence };
}
