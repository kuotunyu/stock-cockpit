// 呼叫端以不同 Map 隔離來源，只合併同鍵、仍未完成的工作。
export function singleFlight(tasks, key, load) {
  if (tasks.has(key)) return tasks.get(key);
  const task = Promise.resolve().then(load).finally(() => {
    // 清除快取後，舊工作可能晚於新工作結束。
    if (tasks.get(key) === task) tasks.delete(key);
  });
  tasks.set(key, task);
  return task;
}

export async function mapLimit(items, limit, mapper) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("併發數必須為正整數");
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await mapper(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}
