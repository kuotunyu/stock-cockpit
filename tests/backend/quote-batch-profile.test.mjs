import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan, validate, summarize } from "../../scripts/quote-latency-model.mjs";

const read = file => readFile(new URL("../../docs/" + file, import.meta.url), "utf8");
for (const [engine, width] of [["chromium", 1440], ["webkit", 390]]) {
  test(`行情量測 ${engine} · 核對批次、決策、暖身與報告分位數`, async () => {
    const data = JSON.parse(await read(`benchmarks/latency-${engine}-${width}-6c45fe2.json`));
    assert.deepEqual([data.engine, data.width, data.repeats], [engine, width, 20]);
    const expected = [...plan(20)];
    assert.equal(data.samples.length, 262);
    assert.equal(expected.length, data.samples.length);
    for (const [i, row] of data.samples.entries()) {
      for (const [key, value] of Object.entries(expected[i])) assert.equal(row[key], value);
      validate(row);
      for (const stamp of [row.preview, row.applied, row.decision, row.dom, row.frame, row.complete,
        ...row.batches.flatMap(b => [b.sent, b.received])]) {
        assert.ok(stamp === null || (Number.isFinite(stamp) && stamp >= 0));
      }
    }
    assert.deepEqual(summarize(data.samples), data.summary);
    const report = await read("quote-batch.md");
    for (const { size, mode, lag, n, frame, decision, complete } of data.summary) {
      assert.equal(n, 20);
      const values = [frame, decision, complete].map(pair => pair.join(" / "));
      const cells = [width, size, lag, mode === "whole" ? "整輪" : "預覽", ...values];
      assert.ok(report.includes("| " + cells.join(" | ") + " |"), cells.join(","));
    }
    const rollback = data.samples.find(r => r.fault === "failure" && r.mode === "preview");
    assert.ok(rollback.frame !== null && rollback.frame < rollback.complete);
    assert.equal(rollback.finalPrice, "1210");
    assert.equal(rollback.fired, 0);
  });
}

test("排除暖身與故障樣本，最近秩 p95 取 20 筆中的第 19 筆", () => {
  const rows = [...plan(20)].map(row => {
    const ms = row.iteration < 0 || row.fault !== "none" ? 999 : 20 - row.iteration;
    return { ...row, frame: ms, complete: ms, decision: ms };
  });
  for (const group of summarize(rows)) {
    assert.equal(group.n, 20);
    assert.deepEqual(group.frame, [10, 19]);
  }
});
