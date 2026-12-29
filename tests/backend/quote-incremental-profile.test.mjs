import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan, summarize, validate } from "../../scripts/quote-latency-model.mjs";

const read = file => readFile(new URL("../../docs/" + file, import.meta.url), "utf8");
for (const [engine, width] of [["chromium",1440], ["webkit",390]]) {
  test(`${engine} 逐批提交樣本與整輪對照，末批失敗仍保有一次提醒`, async () => {
    const data = JSON.parse(await read(`benchmarks/latency-incremental-${engine}-${width}-3fda7be.json`));
    const original = JSON.parse(await read(`benchmarks/latency-${engine}-${width}-6c45fe2.json`));
    const report = await read("quote-incremental.md");
    const expected = [...plan(20, true)];
    assert.deepEqual([data.engine, data.width, data.repeats, data.samples.length], [engine, width, 20, 131]);
    assert.equal(expected.length, data.samples.length);
    for (const [i, sample] of data.samples.entries()) {
      for (const [key, value] of Object.entries(expected[i])) assert.equal(sample[key], value);
      validate(sample);
      if (sample.fault === "failure") {
        assert.ok(sample.frame < sample.batches.at(-1).received);
        assert.equal(sample.finalPrice, "1230");
        assert.equal(sample.history, 1);
      }
    }
    assert.deepEqual(summarize(data.samples), data.summary);
    for (const row of data.summary) {
      const base = original.summary.find(b => b.mode === "whole" && b.size === row.size && b.lag === row.lag);
      assert.equal(row.n, 20);
      const values = ["frame","decision","complete"].flatMap(k => [base[k].join(" / "), row[k].join(" / ")]);
      const cells = [width, row.size, row.lag, ...values];
      assert.ok(report.includes("| " + cells.join(" | ") + " |"), cells.join(", "));
    }
  });
}
