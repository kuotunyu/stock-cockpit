import test from "node:test";
import assert from "node:assert/strict";
import { createForwardVerification, publicationTiming } from "../../forward-verification.mjs";
import { canonicalVerificationScope, currentVerificationIdentity } from "../../verification-policy.mjs";
import { officialCalendarCoversInterval } from "../../verification-calendar.mjs";
import { netReturnPct } from "../../verification-metrics.mjs";

test("the publication interval must end strictly before the Taipei open", () => {
  const open = Date.parse("2026-09-07T09:00:00+08:00");
  const at = delta => new Date(open + delta).toISOString();
  for (const [lo, hi, expected] of [
    [-2, -1, "available-before-open"], [-1, 0, "timing-uncertain"],
    [-1, 1, "timing-uncertain"], [0, 1, "late-publication"]
  ]) {
    assert.equal(publicationTiming({ publicationStartedAt: at(lo), availableConfirmedAt: at(hi) }, "20260907"), expected);
  }
  assert.equal(publicationTiming({ publicationStartedAt: at(-1) }, "20260907"), "timing-uncertain");
  assert.equal(publicationTiming({ availableConfirmedAt: at(-1) }, null), "timing-uncertain");
});

for (const strategy of ["overnight", "swing"]) {
  test(strategy + " preserves the first publication across revisions without HTTP or a database", () => {
    const fixed = "2026-09-04T08:00:00.000Z";
    const engine = createForwardVerification({ nowIso: () => fixed, invalidateSwingVerifySummaryCache() {} });
    const db = {};
    const publish = code => engine.publishVerification(db, strategy, {
      asOf: "2026-09-04", formulaVersion: currentVerificationIdentity(strategy).selectionVersion,
      requestScope: canonicalVerificationScope(strategy), coverage: { complete: true },
      scanQuality: { candidateCount: 1, completedCount: 1, reliable: true, coverageRate: 100 },
      picks: [{ code, exchange: "TWSE", scenario: { key: "midBandDefense" },
        plan: { entry: 100, structuralStop: 95, target: 110 } }],
      groups: { strongContinuation: [{ code, exchange: "TWSE", price: 100 }] }
    });
    const first = publish("2330");
    assert.equal(first.kind, "formal");
    assert.equal(first.publicationStartedAt, fixed);
    assert.equal(first.availableConfirmedAt, null);
    const revision = publish("1101");
    assert.equal(revision.revision, 2);
    assert.notEqual(revision.captureId, first.captureId);
    assert.equal(publish("2330").captureId, first.captureId);
    assert.equal(db.verificationPublications.current[first.publicationKey], first.captureId);
    assert.equal(Object.keys(db.verificationPublications.captures).length, 2);
  });
}

test("a missing month-end proof blocks the benchmark even with both price dates", () => {
  const engine = createForwardVerification({});
  const proof = month => ({ source: "TWSE FMTQIK", requestedAt: "2026-10-02T10:00:00Z",
    observedAt: "2026-10-02T10:01:00Z", coveredFrom: month + "01", coveredThrough: month === "202609" ? "20260929" : "20261001" });
  const calendar = { tradingDays: ["20260929","20261001"], coveredMonths: ["202609","202610"],
    monthEvidence: { "202609": proof("202609"), "202610": proof("202610") }, through: "20261001" };
  const period = () => engine.benchmarkPeriod({ strategy: "overnight", tradeDate: "2026-09-29" },
    calendar, engine.fixedBenchmarkSpec("overnight"));
  assert.equal(officialCalendarCoversInterval(calendar, "20260929", "20261001"), false);
  assert.equal(period(), null);
  calendar.monthEvidence["202609"].coveredThrough = "20260930";
  assert.deepEqual(period(), { entryDate: "20260929", exitDate: "20261001" });
  assert.equal(netReturnPct(null), null);
  assert.equal(netReturnPct(0), -0.47);
});
