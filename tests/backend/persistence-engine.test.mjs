import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPersistence } from "../../persistence.mjs";

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "stock1-engine-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const dbPath = join(dataDir, "db.json");
  const live = { rev: 0, items: [] };
  const lease = { healthy: true };
  const engine = createPersistence({
    dataDir, dbPath, dbBackupDir: join(dataDir, "backups"),
    createEmptyDb: () => ({ rev: 0, items: [] }), loadDb: () => live,
    canWrite: () => lease.healthy
  });
  return { engine, live, lease, disk: async () => JSON.parse(await readFile(dbPath, "utf8")) };
}

test("an unpublished draft blocks only its own queue and the next writer sees the committed revision", async t => {
  const a = await fixture(t), b = await fixture(t);
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const first = a.engine.commitDbMutation(async draft => {
    draft.items.push("A");
    started.resolve();
    await release.promise;
    return ++draft.rev;
  });
  await started.promise;
  const second = a.engine.commitDbMutation(draft => {
    assert.equal(draft.rev, 1);
    draft.items.push("B");
    return ++draft.rev;
  });
  assert.equal(a.engine.pendingCount, 2);
  assert.deepEqual(a.live, { rev: 0, items: [] });
  await b.engine.commitDbMutation(draft => draft.items.push("separate"));
  assert.deepEqual((await b.disk()).items, ["separate"]);
  release.resolve();
  assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  assert.deepEqual(a.live, { rev: 2, items: ["A", "B"] });
  assert.deepEqual(await a.disk(), a.live);
  assert.equal(a.engine.pendingCount, 0);
  assert.equal(b.engine.epoch, 1);
});

test("loss of the lease during mutation rejects both the draft and queued work before publication", async t => {
  const { engine, live, lease, disk } = await fixture(t);
  await engine.saveDb(live);
  const epoch = engine.epoch;
  const first = engine.commitDbMutation(draft => {
    draft.items.push("uncommitted");
    lease.healthy = false;
  });
  const second = engine.commitDbMutation(() => assert.fail("must check lease before invoking the mutator"));
  const failure = error => error.code === "PERSISTENCE_FAILED" && error.status === 503
    && error.cause instanceof Error && error.cause.code === "DATA_DIR_LEASE_LOST";
  await Promise.all([assert.rejects(first, failure), assert.rejects(second, failure)]);
  assert.deepEqual(live.items, []);
  assert.deepEqual(await disk(), live);
  assert.equal(engine.epoch, epoch);
  assert.equal(engine.lastFailure.code, "DATA_DIR_LEASE_LOST");
  assert.equal(engine.pendingCount, 0);
});
