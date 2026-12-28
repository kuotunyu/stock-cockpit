import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPersistence } from "../../persistence.mjs";
import { buildPersonalBackup } from "../../personal-backup.mjs";
import { createPersonalRestore } from "../../personal-restore.mjs";
import { bumpSharedRev } from "../../data-revisions.mjs";

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "stock1-personal-restore-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const dbBackupDir = join(dataDir, "backups"), dbPath = join(dataDir, "db.json");
  const user = { id: "owner", username: "owner" };
  const time = { now: Date.parse("2026-12-22T02:00:00Z") };
  const sessions = Array.from({ length: 9 }, (_, i) => ({
    id: String(i), userId: user.id, expiresAt: "2026-12-23T02:00:00Z",
  }));
  const lists = code => ({ 1: [code], 2: [], 3: [] });
  const live = { sessions, watchLists: { owner: lists("0050") }, priceAlerts: { owner: [] } };
  const policy = {
    appVersion: "test", MAX_WATCHLIST_CODES_PER_LIST: 100, MAX_PRICE_ALERTS: 50,
    normalizeAlertsPayload: structuredClone, normalizeWatchListsPayload: structuredClone,
    canonicalizeTradeInstrumentProvenance: async payload => ({ payload, warnings: [] }),
  };
  const bundle = buildPersonalBackup({ ...live, watchLists: { owner: lists("2330") } }, user, policy);
  const options = { watchLists: "replace", alerts: "replace", trades: "replace", stockNotes: "merge", companyProfiles: "skip" };
  const fault = { writable: true, epoch: 0, afterPoint: () => {} };
  const store = createPersistence({ dataDir, dbPath, dbBackupDir, loadDb: () => live,
    createEmptyDb: () => ({}), canWrite: () => fault.writable });
  await store.saveDb(live);
  const engine = createPersonalRestore({
    dbBackupDir, previewPolicy: policy, clock: () => time.now,
    persistence: {
      ...store, get epoch() { return store.epoch + fault.epoch; },
      async writeFileAtomic(path, data) {
        await store.writeFileAtomic(path, data);
        fault.afterPoint();
      },
    },
    requireCurrentMutationAuth: (_, auth) => auth, reauthenticate() {}, recheckPassword() {},
  });
  return {
    live, fault, time, engine,
    preview: (i = 0) => engine.buildPersonalRestorePreview(live, user, sessions[i], bundle, options),
    commit: (preview, i = 0) => engine.commitPersonalRestore(live, { user, session: sessions[i] },
      { confirmation: "RESTORE", previewToken: preview.previewToken }),
    disk: async () => JSON.parse(await readFile(dbPath, "utf8")),
    points: async () => (await readdir(dbBackupDir)).filter(name => name.startsWith("stock1-pre-restore-")),
    point: async name => JSON.parse(await readFile(join(dbBackupDir, name), "utf8")),
  };
}

test("八份預覽滿額時仍能提交最早一份，還原點保存提交前內容，成功後不能重播", async t => {
  const f = await fixture(t);
  const first = await f.preview();
  for (let i = 1; i < 8; i++) await f.preview(i);
  const before = structuredClone(f.live);
  const result = await f.commit(first);
  assert.deepEqual(await f.point(result.restorePoint.fileName), before);
  assert.deepEqual(f.live.watchLists.owner[1], ["2330"]);
  assert.deepEqual(await f.disk(), f.live);
  await assert.rejects(f.commit(first), { code: "RESTORE_PREVIEW_INVALID" });
});

test("第九份淘汰最早預覽，跨 session 不能使用，滿十分鐘失效", async t => {
  const f = await fixture(t);
  const tokens = [];
  for (let i = 0; i < 9; i++) tokens.push(await f.preview(i));
  await assert.rejects(f.commit(tokens[0]), { code: "RESTORE_PREVIEW_INVALID" });
  await assert.rejects(f.commit(tokens[1], 2), { code: "RESTORE_PREVIEW_INVALID" });
  f.time.now += 600000;
  await assert.rejects(f.commit(tokens[1], 1), { code: "RESTORE_PREVIEW_INVALID" });
});

test("共享備註版本更新時不覆寫私有清單", async t => {
  const f = await fixture(t);
  const token = await f.preview();
  bumpSharedRev(f.live, "stockNotes");
  await assert.rejects(f.commit(token), { code: "RESTORE_PREVIEW_STALE" });
  assert.deepEqual(f.live.watchLists.owner[1], ["0050"]);
});

test("連續三次建立還原點都遇到版本漂移，清掉不穩定快照並釋放鎖", async t => {
  const f = await fixture(t);
  f.fault.afterPoint = () => f.fault.epoch++;
  await assert.rejects(f.commit(await f.preview()), { code: "RESTORE_SNAPSHOT_BUSY" });
  assert.equal(f.fault.epoch, 3);
  assert.deepEqual(await f.points(), []);
  assert.deepEqual(await f.disk(), f.live);
  assert.equal(f.engine.isBusy(), false);
});

test("還原點落盤後失去寫入權，草稿不發佈，重新預覽可恢復", async t => {
  const f = await fixture(t);
  const before = structuredClone(f.live);
  f.fault.afterPoint = () => { f.fault.writable = false; };
  await assert.rejects(f.commit(await f.preview()), { code: "PERSISTENCE_FAILED" });
  assert.deepEqual(f.live, before);
  assert.deepEqual(await f.disk(), before);
  f.fault.writable = true;
  f.fault.afterPoint = () => {};
  assert.equal((await f.commit(await f.preview())).ok, true);
});
