import test from "node:test";
import assert from "node:assert/strict";
import "../../portfolio-risk.js";
import "../../quote-alert-core.js";
import { tradeTick } from "../../broker-stream.mjs";

const core = globalThis.Stock1Quotes;
const now = Date.parse("2026-09-07T10:00:00+08:00");
const iso = delta => new Date(now + delta).toISOString();
const alert = Object.freeze({ code: "2330", op: ">=", price: 100, cross: true, createdAt: iso(-180000) });
const stock = Object.freeze({ sourceKind: "realtime", priceOrigin: "mis-z", price: 100, asOf: iso(0) });
const evaluate = options => core.evaluateAlert({ alert, stock, now, selectedSource: "mis", ...options });
const empty = { sample: null, record: null };

test("HTTP Date bounds intersect, choose nearest zero and reset after a clock jump", () => {
  const observe = (bounds, offset) => core.clockBounds(bounds, iso(0), now + offset, now + offset + 100);
  const first = Object.freeze(observe(null, -200));
  assert.equal(core.clockOffset(first), 100);
  assert.deepEqual(observe(first, 500), { low: 100, high: 500 });
  assert.equal(core.clockOffset(observe(null, 500)), 0);
  assert.equal(core.clockOffset(observe(first, 4000)), -3000);
  assert.equal(core.clockBounds(first, "bad", now, now), first);
  assert.equal(core.clockBounds(first, iso(0), now, now - 1), first);
});

test("same-day trade acceptance agrees with the broker at millisecond boundaries", () => {
  for (const delta of [-30001, -30000, 0, 2000, 2001]) {
    const data = { symbol: alert.code, time: (now + delta) * 1000 + 999, price: 100, size: 1, serial: 1 };
    const tick = tradeTick({ event: "data", channel: "trades", data }, alert.code, now);
    assert.equal(!core.timeIssue(now + delta, now, core.TRADE_MAX_AGE_MS), Boolean(tick));
  }
});

test("only current trade prices qualify, never zero or a reference price", () => {
  const level = { ...alert, cross: false, op: "<=" };
  const prior = evaluate({ stock: { ...stock, price: 99 } }).sample;
  for (const patch of [{ price: null }, { price: 0 }, { priceStale: true }, { quoteMissing: true },
    { priceOrigin: "mis-pz" }, { priceOrigin: "mis-oz" }, { source: "Yahoo" }]) {
    const invalid = { ...stock, ...patch };
    assert.equal(core.eligibleSnapshot(invalid, "2026-09-07"), false);
    assert.deepEqual(evaluate({ stock: invalid, alert: level }), empty);
    assert.deepEqual(evaluate({ stock: invalid, prior }), empty);
  }
  for (const asOf of ["2026-09-07", iso(-120001), iso(2001)]) {
    assert.deepEqual(evaluate({ stock: { ...stock, asOf }, alert: level }), empty);
  }
  for (const delta of [-120000, 2000]) {
    const result = evaluate({ stock: { ...stock, asOf: iso(delta) }, alert: level });
    assert.equal(result.record.triggeredAt, iso(Math.max(delta, 0)));
  }
});

test("crossing requires continuity in both clocks and an unchanged source", () => {
  for (const [op, price] of [[">=", 99], ["<=", 101]]) {
    const rule = { ...alert, op };
    const baseline = (quoted, observed) => Object.freeze(evaluate({
      stock: { ...stock, price, asOf: iso(-quoted) }, now: now - observed, alert: rule
    }).sample);
    const prior = baseline(60000, 60000);
    const hit = evaluate({ alert: rule, prior });
    assert.equal(hit.sample, null);
    assert.deepEqual(hit.record, { fromPrice: price, fromQuotedAt: iso(-60000),
      price: 100, quotedAt: iso(0), triggeredAt: iso(0), source: "mis-z" });
    for (const changes of [{ prior: baseline(60001, 60000) }, { prior: baseline(60000, 60001) },
      { selectedSource: "broker" }, { stock: { ...stock, priceOrigin: "broker-last" } }]) {
      const result = evaluate({ alert: rule, prior, ...changes });
      assert.equal(result.record, null);
      assert.equal(result.sample.price, 100);
    }
    for (const delta of [-60000, -60001]) {
      const result = evaluate({ alert: rule, prior, stock: { ...stock, asOf: iso(delta) } });
      assert.equal(result.sample, prior);
      assert.equal(result.record, null);
    }
  }
});

test("the previous quote expires even when both gaps are exactly one minute", () => {
  for (const age of [120000, 120001]) {
    const prior = evaluate({
      stock: { ...stock, price: 99, asOf: iso(-age) }, now: now - 60000
    }).sample;
    const next = { ...stock, asOf: iso(60000 - age) };
    const result = evaluate({ stock: next, prior });
    assert.equal(Boolean(result.record), age === 120000);
    assert.deepEqual(evaluate({ stock: next, alert: { ...alert, createdAt: iso(0) }, prior }), empty);
  }
});
