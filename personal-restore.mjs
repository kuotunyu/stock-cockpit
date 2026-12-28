import { cloneJson } from "./verification-metrics.mjs";
import { mkdir, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { bumpDataRev, getSharedRev, bumpSharedRev, currentPersonalRevisions, samePersonalRevisions } from "./data-revisions.mjs";
import { portableError } from "./personal-backup.mjs";
import { planPortableNotes, prepareRestorePreview } from "./restore-preview.mjs";

const PERSONAL_RESTORE_TOKEN_TTL_MS = 10 * 60 * 1000;
const PERSONAL_RESTORE_TOKEN_MAX = 8;
const PERSONAL_RESTORE_POINT_KEEP = 14;
function currentRestoreBinding(db, userId) {
  return {
    revisions: currentPersonalRevisions(db, userId),
    stockNotesRev: getSharedRev(db, "stockNotes"),
  };
}

function isRestorePreviewStale(db, entry) {
  const current = currentRestoreBinding(db, entry.userId);
  return !samePersonalRevisions(current.revisions, entry.expectedRevisions)
    || current.stockNotesRev !== entry.expectedStockNotesRev;
}


function applyRestoreDraft(currentDb, currentUser, entry, restorePoint) {
  // 不只依賴 rev：再算一次共享容量，防止外部工具直接改 DB 卻漏 bump 的情況。
  const notesPlan = planPortableNotes(currentDb, currentUser, entry.canonical.portableNotes);
  const sections = entry.publicPlan.sections;
  currentDb.watchLists ||= {};
  currentDb.priceAlerts ||= {};
  currentDb.trades ||= {};
  currentDb.stockNotes ||= {};
  if (sections.watchLists.changed) currentDb.watchLists[currentUser.id] = cloneJson(entry.canonical.watchLists);
  if (sections.alerts.changed) currentDb.priceAlerts[currentUser.id] = cloneJson(entry.canonical.alerts);
  if (sections.trades.changed) currentDb.trades[currentUser.id] = cloneJson(entry.canonical.trades);
  if (sections.tradePlans.changed) { currentDb.tradePlans ||= {}; currentDb.tradePlans[currentUser.id] = cloneJson(entry.canonical.tradePlans); }
  if (sections.watchLists.changed) bumpDataRev(currentDb, currentUser.id, "watchLists");
  if (sections.alerts.changed) bumpDataRev(currentDb, currentUser.id, "alerts");
  if (sections.trades.changed) bumpDataRev(currentDb, currentUser.id, "trades");
  if (sections.tradePlans.changed) bumpDataRev(currentDb, currentUser.id, "tradePlans");
  for (const note of notesPlan.additions) {
    currentDb.stockNotes[note.code] ||= [];
    currentDb.stockNotes[note.code].push({
      ...cloneJson(note),
      userId: currentUser.id,
      userName: currentUser.displayName || currentUser.username,
    });
  }
  if (notesPlan.additions.length) bumpSharedRev(currentDb, "stockNotes");

  return {
    ok: true,
    revisions: currentPersonalRevisions(currentDb, currentUser.id),
    applied: {
      watchLists: "replaced",
      alerts: "replaced",
      trades: "replaced",
      tradePlans: sections.tradePlans.mode === 'preserve' ? 'preserved' : 'replaced',
      stockNotes: { added: notesPlan.addCount, duplicates: notesPlan.duplicateCount },
      companyProfiles: "skipped",
    },
    warnings: entry.publicPlan.warnings,
    restorePoint,
  };
}

export function createPersonalRestore({
  persistence, dbBackupDir, requireCurrentMutationAuth, reauthenticate, recheckPassword,
  previewPolicy, clock = () => Date.now(),
}) {
  const { commitDbMutation, writeFileAtomic, persistenceFailure } = persistence;
  const personalRestorePreviews = new Map();
  let personalRestoreCommitInProgress = false;

  function prunePersonalRestorePreviews(now = clock()) {
    for (const [token, preview] of personalRestorePreviews) {
      if (!preview || preview.expiresAtMs <= now) personalRestorePreviews.delete(token);
    }
  }

  async function prunePersonalRestorePoints() {
    try {
      const files = (await readdir(dbBackupDir))
        .filter((name) => /^stock1-pre-restore-.+\.json$/.test(name))
        .sort();
      while (files.length > PERSONAL_RESTORE_POINT_KEEP) {
        await unlink(join(dbBackupDir, files.shift()));
      }
    } catch (error) {
      if (error?.code !== "ENOENT") console.warn("[Stock1] 還原點輪替失敗：", error.message);
    }
  }

  async function buildPersonalRestorePreview(db, user, session, bundle, options) {
    const previewEpoch = persistence.epoch;
    const { publicPlan, revisions, canonical } = await prepareRestorePreview(db, user, bundle, options, previewPolicy);
    if (personalRestoreCommitInProgress || persistence.epoch !== previewEpoch) {
      throw portableError("RESTORE_PREVIEW_STALE", "預覽期間資料剛好更新，請再試一次", 409, {
        currentRevisions: currentPersonalRevisions(db, user.id),
      });
    }

    for (const [existingToken, existing] of personalRestorePreviews) {
      if (existing.userId === user.id && existing.sessionId === session.id) personalRestorePreviews.delete(existingToken);
    }
    prunePersonalRestorePreviews();
    // 只在新增時騰出空位，提交第八份有效預覽時不能淘汰任何人。
    while (personalRestorePreviews.size >= PERSONAL_RESTORE_TOKEN_MAX) {
      personalRestorePreviews.delete(personalRestorePreviews.keys().next().value);
    }
    const previewToken = randomBytes(32).toString("base64url");
    const expiresAtMs = clock() + PERSONAL_RESTORE_TOKEN_TTL_MS;
    personalRestorePreviews.set(previewToken, {
      userId: user.id,
      sessionId: session.id,
      expiresAtMs,
      expectedRevisions: revisions,
      expectedStockNotesRev: getSharedRev(db, "stockNotes"),
      publicPlan,
      canonical,
    });
    return { ok: true, previewToken, expiresAt: new Date(expiresAtMs).toISOString(), plan: cloneJson(publicPlan) };
  }

  async function writePointAndApply(currentDb, currentUser, entry) {
    // 檔案系統錯誤（EACCES／ENOSPC…）以前會原樣帶著絕對路徑回給客戶端；
    // 統一包成 PERSISTENCE_FAILED（503，訊息不含路徑），比照 health 的 coarse errno 原則。
    try {
      await mkdir(dbBackupDir, { recursive: true });
    } catch (error) {
      throw persistenceFailure(error);
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const createdAt = new Date(clock()).toISOString();
      const fileName = `stock1-pre-restore-${createdAt.replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.json`;
      const restorePointPath = join(dbBackupDir, fileName);
      const snapshotEpoch = persistence.epoch;
      const preCommitSnapshot = `${JSON.stringify(currentDb, null, 2)}\n`;
      try {
        await writeFileAtomic(restorePointPath, preCommitSnapshot);
      } catch (error) {
        throw persistenceFailure(error);
      }
      const stillValid = currentDb.sessions.some(
        (session) => session.id === entry.sessionId
          && session.userId === entry.userId
          && new Date(session.expiresAt).getTime() > clock(),
      );
      const personalStateStale = isRestorePreviewStale(currentDb, entry) || !stillValid;
      if (!personalStateStale && persistence.epoch === snapshotEpoch) {
        return applyRestoreDraft(currentDb, currentUser, entry, { fileName, createdAt });
      }
      await unlink(restorePointPath).catch(() => {});
      if (personalStateStale) {
        throw portableError("RESTORE_PREVIEW_STALE", "資料已在預覽後更新，請重新預覽再還原", 409, {
          currentRevisions: currentPersonalRevisions(currentDb, entry.userId),
        });
      }
    }
    throw portableError("RESTORE_SNAPSHOT_BUSY", "資料庫正在更新，暫時無法建立精確還原點；請稍後重新預覽", 409);
  }

  async function commitPersonalRestore(db, auth, input, clientAddress = "") {
    if (input?.confirmation !== "RESTORE") {
      throw portableError("RESTORE_CONFIRMATION_REQUIRED", "請輸入 RESTORE 確認還原", 400);
    }
    reauthenticate(auth, input, clientAddress);
    prunePersonalRestorePreviews();
    const token = String(input?.previewToken || "");
    const entry = personalRestorePreviews.get(token);
    if (!entry || entry.userId !== auth.user.id || entry.sessionId !== auth.session?.id) {
      throw portableError("RESTORE_PREVIEW_INVALID", "還原預覽已失效，請重新選擇備份檔", 409);
    }
    if (personalRestoreCommitInProgress) {
      throw portableError("PERSONAL_RESTORE_IN_PROGRESS", "另一個還原作業正在進行，請稍後再試", 409);
    }
    if (!db.sessions.some((session) => session.id === entry.sessionId && session.userId === entry.userId)) {
      personalRestorePreviews.delete(token);
      throw portableError("RESTORE_PREVIEW_INVALID", "登入狀態已變更，請重新登入並預覽", 409);
    }
    // 驗證成功就先消耗，避免同一 token 的平行請求同時越過第一道檢查。
    personalRestorePreviews.delete(token);
    if (isRestorePreviewStale(db, entry)) {
      throw portableError("RESTORE_PREVIEW_STALE", "資料已在預覽後更新，請重新預覽再還原", 409, {
        currentRevisions: currentPersonalRevisions(db, auth.user.id),
      });
    }
    personalRestoreCommitInProgress = true;
    try {
      const result = await commitDbMutation(async (currentDb) => {
        // 可能在 transaction queue 等待過；正式進入臨界區後必須再驗 session 與 preview binding。
        const { user: currentUser, session: currentSession } = requireCurrentMutationAuth(currentDb, auth);
        const sessionStillValid = currentSession.id === entry.sessionId && currentUser.id === entry.userId;
        if (!sessionStillValid || isRestorePreviewStale(currentDb, entry)) {
          throw portableError("RESTORE_PREVIEW_STALE", "資料已在預覽後更新，請重新預覽再還原", 409, {
            currentRevisions: currentPersonalRevisions(currentDb, entry.userId),
          });
        }
        // 自行改密碼會保留目前 session；因此仍需在 queue 內對最新 passwordHash 再驗一次。
        recheckPassword(currentUser, input);
        return writePointAndApply(currentDb, currentUser, entry);
      });
      await prunePersonalRestorePoints();
      return result;
    } finally {
      personalRestoreCommitInProgress = false;
    }
  }

  return { buildPersonalRestorePreview, commitPersonalRestore, isBusy: () => personalRestoreCommitInProgress };
}
