import assert from "node:assert/strict";

const cases = [[1, 0], [25, 0], [100, 0], [101, 0], [101, 180], [300, 180]];

export function* plan(repeats, incremental = false) {
  assert.ok(Number.isSafeInteger(repeats) && repeats > 0);
  const modes = incremental ? ["incremental"] : ["whole", "preview"];
  for (const [size, lag] of cases) {
    for (let i = -1; i < repeats; i++) {
      for (const mode of i % 2 ? [...modes].reverse() : modes) {
        yield { size, mode, lag, fault: "none", iteration: i };
      }
    }
  }
  for (const fault of ["reverse", "failure", "fallback", "missing", "old"]) {
    for (const mode of modes) yield { size: 101, mode, lag: 180, fault, iteration: 0 };
  }
}

export function validate(row) {
  const { size, mode, fault, batches, decision, applied, dom, frame, complete } = row;
  const failure = fault === "failure";
  const trade = ["none", "reverse", "failure"].includes(fault);
  const preview = size > 100 && mode === "preview" && trade;
  assert.equal(batches.length, Math.ceil(size / 100));
  batches.forEach(({ sent, received, count, ok }, index) => {
    assert.equal(count, Math.min(100, size - index * 100));
    assert.equal(ok, !(failure && index === 1));
    assert.ok(sent >= 0 && sent <= received && received <= complete);
  });
  assert.equal(row.error, failure);
  if (mode === "incremental") {
    assert.equal(row.checks, batches.length);
    assert.equal(row.preview, null);
    assert.equal(row.fired, Number(trade));
    assert.equal(row.history, row.fired);
    assert.equal(row.finalPrice, ["old", "missing"].includes(fault) ? "1210" : "1230");
    assert.equal(row.failedCount, failure ? 1 : 0);
    if (trade) {
      assert.ok(applied !== null && applied >= batches[0].received);
      assert.ok(decision !== null && applied <= decision && decision <= dom && dom <= complete);
      assert.ok(frame !== null && frame >= dom);
    }
    return;
  }
  assert.equal(row.checks, Number(!failure));
  assert.equal(row.fired, Number(!failure && trade));
  assert.equal(row.history, row.fired);
  assert.equal(row.preview !== null, preview);
  if (failure && !preview) assert.equal(dom, null);
  if (fault === "old" || fault === "missing") assert.equal(dom, null);
  if (dom !== null) assert.ok(dom <= complete);
  if (frame !== null) assert.ok(dom !== null && frame >= dom);
  assert.equal(row.finalPrice, failure || ["old", "missing"].includes(fault) ? "1210" : "1230");
  if (failure) {
    assert.equal(decision, null);
    assert.equal(applied, null);
  } else {
    assert.ok(decision !== null && decision >= Math.max(...batches.map(b => b.received)) && decision <= complete);
  }
  if (preview) assert.ok(row.preview >= batches[0].received && dom !== null && dom >= row.preview);
  if (!failure && trade) {
    assert.ok(applied !== null && applied >= Math.max(...batches.map(b => b.received)) && applied <= decision);
    assert.ok(dom !== null && frame !== null && frame >= dom);
    if (!preview) assert.ok(dom >= decision);
  }
}

export function summarize(rows) {
  const results = [];
  for (const [size, lag] of cases) {
    for (const mode of ["whole", "preview", "incremental"].filter(m => rows.some(row => row.mode === m))) {
      const group = rows.filter(r => r.mode === mode && r.size === size && r.lag === lag && r.fault === "none" && r.iteration >= 0);
      assert.ok(group.length);
      const summary = { size, lag, mode, n: group.length };
      for (const key of ["frame", "decision", "complete"]) {
        const values = group.map(row => row[key]).sort((a, b) => a - b);
        summary[key] = [0.5, 0.95].map(p => values[Math.ceil(p * values.length) - 1]);
      }
      results.push(summary);
    }
  }
  return results;
}
