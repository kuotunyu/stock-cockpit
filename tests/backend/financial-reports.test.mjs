import test from "node:test";
import assert from "node:assert/strict";
import { t86Row, tpexInstiRow, twseMarginRow, tpexMarginRow } from "../helpers/fixtures.mjs";
import { createInstitutional } from "../../institutional-flows.mjs";
import { createMargin } from "../../margin-trading.mjs";
import { createDailyReport } from "../../daily-report.mjs";
import { rocYearMonthToIso } from "../../fundamentals.mjs";
import { latestUpstreamDate, createSurveillanceBoard } from "../../surveillance-board.mjs";
import { attentionEntry } from "../../market-risk.mjs";

const options = { defaultCodes: [], parsePercentNumber: Number };

test("法人資料不混用過期的上市報表與當日上櫃報表", async t => {
  t.mock.method(globalThis, "fetch", async url => ({
    ok: true, json: async () => url.includes("T86")
      ? { stat: "OK", date: "20260105", data: [t86Row({ code: "2330" })] }
      : { tables: [{ date: "115/01/06", data: [tpexInstiRow({ code: "5347" })] }] },
  }));
  const report = await createInstitutional(options).getInstitutionalData({ dateCompact: "20260106" });
  assert.deepEqual(Object.keys(report.records), ["5347"]);
  assert.equal(report.records["5347"].asOf, "2026/01/06");
  assert.match(report.warnings.join(), /TWSE.*日期/);
});

test("融資券保留有效市場，拒收上櫃未來日期", async t => {
  t.mock.method(globalThis, "fetch", async url => ({
    ok: true, json: async () => url.includes("MI_MARGN")
      ? { stat: "OK", tables: [{}, { data: [twseMarginRow({ code: "2330" })] }] }
      : { tables: [{ date: "20260107", data: [tpexMarginRow({ code: "5347" })] }] },
  }));
  const report = await createMargin(options).getMarginData({ dateCompact: "20260106" });
  assert.deepEqual(Object.keys(report.records), ["2330"]);
  assert.match(report.warnings.join(), /TPEx.*日期/);
});

test("同日併發讀取只回查一次，個人選股清單各自過濾，來源失敗不推定尚未公布", async () => {
  const calls = [];
  const load = createDailyReport({ ...options, source: "fixture", label: "明細", ttlMs: 60000,
    fetchDay: async day => {
      calls.push(day);
      return day === "20260106" ? { rows: [], warnings: ["timeout"] }
        : { rows: [{ code: "2330" }, { code: "5347" }], warnings: [] };
    },
  });
  const [a, b] = await Promise.all(["2330", "5347"].map(code => load({ codes: [code], dateCompact: "20260106" })));
  assert.deepEqual(calls, ["20260106", "20260105"]);
  assert.equal(a.requestedDate, "2026-01-06");
  assert.equal(a.date, "2026-01-05");
  assert.doesNotMatch(a.warnings.join(), /尚未公布/);
  assert.deepEqual(Object.keys(a.records), ["2330"]);
  assert.deepEqual(Object.keys(b.records), ["5347"]);
  assert.equal((await load({ dateCompact: "20260106" })).recordCount, 2);
  assert.equal(calls.length, 2);
});

test("營收月份超界、注意股缺公告日與名單缺日期不補成今天", () => {
  assert.equal(rocYearMonthToIso("11500"), "");
  assert.equal(rocYearMonthToIso("11513"), "");
  assert.equal(rocYearMonthToIso("11501"), "2026-01");
  assert.equal(latestUpstreamDate([{}], row => row.Date), "");
  assert.equal(attentionEntry("2330", 1, undefined, "測試").split("|")[2], "");
});

test("處置看板抓取失敗只沿用同日快取，跨日清楚警示", async () => {
  const { survFetchRecords } = createSurveillanceBoard({ dataDir: "." });
  const warnings = [];
  const read = (date, fn) => survFetchRecords("fixture", date, "測試", warnings, fn);
  const fail = () => { throw new Error("503"); };
  const rows = [{ code: "2330" }];
  await read("20260105", () => rows);
  assert.deepEqual(await read("20260105", fail), rows);
  assert.match(warnings[0], /沿用/);
  assert.deepEqual(await read("20260106", fail), []);
  assert.doesNotMatch(warnings[1], /沿用/);
  assert.match(warnings[1], /503/);
});
