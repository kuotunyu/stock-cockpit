// 每個資料庫獨立持有佇列與備份節流。應用層提供已完成遷移的 live DB 以及租約狀態。
import { mkdir, open, readFile, rename, copyFile, readdir, unlink } from "node:fs/promises";
import { constants as fsConstants, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { toTaipeiCompactDate } from "./date-utils.mjs";

export function createPersistence({ dataDir, dbPath, dbBackupDir, createEmptyDb, loadDb, canWrite }) {
  let dbSaveQueue = Promise.resolve();
  let dbSavePendingCount = 0;
  let dbMutationQueue = Promise.resolve();
  let dbMutationPendingCount = 0;
  let preparing = false;
  let saving = false;
  let nestedSave = false;
  let lastSuccessAt = null;
  let dbMutationEpoch = 0;
  let lastDbBackupDay = "";
  const atomicWriteQueues = new Map();
  const DB_MUTATION_SKIPPED = Symbol("stock1-db-mutation-skipped");

  function skipDbMutation(value = undefined) {
    return { [DB_MUTATION_SKIPPED]: true, value };
  }

  function getDbMutationEpochForTest() {
    return dbMutationEpoch;
  }

  // 寫入失敗原本只有兩個出口：回 503 給當次 caller、印一行 log。但磁碟滿了或權限壞掉時，
  // 之後每一筆寫入都會失敗，而 `/api/health` 仍然一路回 ok:true——探針說「健康」，
  // 使用者卻存不了任何東西。這裡把最後一次失敗留下來，讓 health 說得出「現在還能不能寫」。
  // 只留 coarse code（ENOSPC／EACCES…），不留訊息與路徑：health 是公開免登入端點。
  let lastPersistenceFailure = null;

  const FS_ERROR_CODE_PATTERN = /^[A-Z][A-Z_]{1,31}$/;

  function coarsePersistenceErrorCode(error) {
    for (const candidate of [error?.code, error?.cause?.code]) {
      const code = String(candidate || "");
      if (FS_ERROR_CODE_PATTERN.test(code)) return code;
    }
    return "UNKNOWN";
  }

  function recordPersistenceFailure(error) {
    lastPersistenceFailure = { at: new Date().toISOString(), code: coarsePersistenceErrorCode(error) };
  }

  function clearPersistenceFailure() {
    lastPersistenceFailure = null;
  }

  function persistenceFailure(error) {
    if (error?.code === "PERSISTENCE_FAILED") return error;
    console.error("[Stock1] 主資料庫寫入失敗，未發布的記憶體草稿已丟棄：", error?.message || error);
    recordPersistenceFailure(error);
    return Object.assign(new Error("資料暫時無法安全儲存，請稍後再試。"), {
      code: "PERSISTENCE_FAILED",
      status: 503,
      cause: error,
    });
  }


  // 所有 runtime DB mutation 都必須把「重驗條件 → 改草稿 → 原子落盤 → 發布」放進同一條佇列。
  // copy-on-write 可避免 A 尚未落盤或最後失敗時，並行 GET 讀到未提交內容；B 也只會從已發布版本開始。
  function commitDbMutation(mutator) {
    dbMutationPendingCount += 1;
    const operation = dbMutationQueue
      .then(async () => {
        if (!canWrite()) {
          throw persistenceFailure(Object.assign(new Error("DATA_DIR writer lease 已失效"), { code: "DATA_DIR_LEASE_LOST" }));
        }
        preparing = true;
        const liveDb = await loadDb();
        const baselineText = JSON.stringify(liveDb);
        const draft = JSON.parse(baselineText);
        const result = await mutator(draft);
        if (result?.[DB_MUTATION_SKIPPED]) {
          if (JSON.stringify(draft) !== baselineText) {
            throw Object.assign(new Error("skipDbMutation() 不可搭配已修改的 draft"), {
              code: "DB_MUTATION_SKIP_DIRTY",
              status: 500,
            });
          }
          return result.value;
        }
        if (!canWrite()) {
          throw persistenceFailure(Object.assign(new Error("DATA_DIR writer lease 已失效"), { code: "DATA_DIR_LEASE_LOST" }));
        }
        try {
          preparing = false;
          await enqueueSave(draft, true);
        } catch (error) {
          throw persistenceFailure(error);
        }
        // 保留 dbCache 根物件的 identity，讓既有讀者在落盤成功後原子式看見完整新版本。
        for (const key of Object.keys(liveDb)) delete liveDb[key];
        Object.assign(liveDb, draft);
        return result;
      });
    // queue tail 永遠保持 fulfilled：業務 4xx 或已安全丟棄的 persistence failure
    // 只回給本次 caller，不可污染下一筆 mutation 或讓正常 shutdown 誤判失敗。
    dbMutationQueue = operation.then(() => undefined, () => undefined);
    return operation.finally(() => {
      preparing = false;
      dbMutationPendingCount = Math.max(0, dbMutationPendingCount - 1);
    });
  }

  async function renameAtomicTemp(tmpPath, targetPath) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(tmpPath, targetPath);
        return;
      } catch (error) {
        const retryable = ["EPERM", "EACCES", "EBUSY"].includes(error?.code);
        if (!retryable || attempt >= 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 10 * (2 ** attempt)));
      }
    }
  }

  // POSIX 上「rename 本身」要真正 durable，必須再 fsync 父目錄——否則斷電後可能回到
  // 舊的 directory entry。Windows 沒有這個概念（對目錄開 handle 會 EISDIR／EPERM），
  // 拿不到就是拿不到：這裡吞掉錯誤，並在 writeFileAtomic 的註解裡誠實界定邊界，不假裝有。
  async function syncDirectory(directoryPath) {
    let handle = null;
    try {
      handle = await open(directoryPath, "r");
      await handle.sync();
    } catch {
      // 不支援 directory fsync 的平台／檔案系統：略過。
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  // 原子寫入：先寫 .tmp、fsync、再 rename（Node 的 rename 在 Windows 也會覆蓋既有檔）。
  //
  // **durability 邊界（不要再擴大宣稱）**：
  //   • 行程層級崩潰（Ctrl+C、kill -9、未捕捉例外）→ 安全。資料已在 page cache，
  //     rename 是原子的，原檔永遠是完整 JSON，最多留下一個 .tmp 殘檔。
  //   • 斷電／OS 崩潰 → 這裡 fsync 過 temp 檔內容才 rename，所以不會出現
  //     「檔名換好了、內容卻是空的或半截」這個經典視窗（POSIX 上沒有 fsync 就會）。
  //     父目錄的 fsync 是 best-effort：**Windows 上做不到**，所以在 Windows 斷電時
  //     rename 本身仍可能沒落地（結果是回到舊版本，不是壞檔）。
  //   • 磁碟本身謊報 flush（消費級 SSD 的 write cache）→ 任何使用者空間程式都無解。
  // 真正的最後一道防線是 backups/ 的每日還原點與 loadDb 的壞檔回復，不是這個函式。
  function writeFileAtomic(path, data) {
    const previousWrite = atomicWriteQueues.get(path) || Promise.resolve();
    const pendingWrite = previousWrite
      .catch(() => {})
      .then(async () => {
        const tmpPath = `${path}.tmp`;
        // Never follow a stale/hostile temp symlink or overwrite a hard-linked inode.
        // O_EXCL (`wx`) also closes the unlink -> create race against another process.
        await unlink(tmpPath).catch((error) => {
          if (error?.code !== "ENOENT") throw error;
        });
        const handle = await open(tmpPath, "wx");
        try {
          await handle.writeFile(data, { encoding: "utf8" });
          // fsync 失敗要往外丟：那代表「內容可能沒落地」，此時**絕不能** rename，
          // 否則就是拿一份不確定的資料蓋掉一份確定完整的資料。舊檔留著才是對的。
          await handle.sync();
        } finally {
          await handle.close();
        }
        await renameAtomicTemp(tmpPath, path);
        await syncDirectory(dirname(path));
      });

    atomicWriteQueues.set(path, pendingWrite);
    return pendingWrite.finally(() => {
      if (atomicWriteQueues.get(path) === pendingWrite) atomicWriteQueues.delete(path);
    });
  }

  const DB_BACKUP_KEEP = 14;
  // 每日備份順手帶上不可重建的 sidecar（與 scripts/backup.mjs 的 SOURCES 一致；risk-cache 重抓就有，不帶）。
  // 檔名前綴刻意不落在 validateBackupWriterEntries 的 writer 命名（stock1-db-／stock1-pre-restore-）裡。
  const SIDECAR_BACKUPS = Object.freeze([
    { file: "fundamentals-cache.json", prefix: "stock1-fundamentals" },
    { file: "surveillance-history.json", prefix: "stock1-surveillance" },
  ]);
  function resetDailyBackupThrottleForTest() {
    lastDbBackupDay = "";
  }

  // 每天第一次寫入前，把「昨天最後的好版本」複製進 backups/，保留最近 14 份。
  // 備份失敗只警告不擋寫入（備份是保險，不是主流程）。
  async function backupDbDaily() {
    const today = toTaipeiCompactDate();
    if (lastDbBackupDay === today || !existsSync(dbPath)) return;
    try {
      await mkdir(dbBackupDir, { recursive: true });
      const dailyPath = join(dbBackupDir, `stock1-db-${today}.json`);
      try {
        // 同一天重啟後 lastDbBackupDay 會歸零；EXCL 確保既有 rollback point 永不被覆寫。
        await copyFile(dbPath, dailyPath, fsConstants.COPYFILE_EXCL);
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
      }
      // 只有 rollback point 已成功建立（或同日檔案原本就存在）才節流；
      // 暫時性檔案系統錯誤要讓下一次 saveDb 在同一天自動重試。
      lastDbBackupDay = today;
      const files = (await readdir(dbBackupDir)).filter((name) => /^stock1-db-\d{8}\.json$/.test(name)).sort();
      while (files.length > DB_BACKUP_KEEP) {
        await unlink(join(dbBackupDir, files.shift())).catch(() => {});
      }
      for (const { file, prefix } of SIDECAR_BACKUPS) {
        const source = join(dataDir, file);
        if (!existsSync(source)) continue;
        try {
          // 複製前先確認解析得了：壞掉的 sidecar 複製過去只會把好備份輪替掉。
          JSON.parse(await readFile(source, "utf8"));
          await copyFile(source, join(dbBackupDir, `${prefix}-${today}.json`), fsConstants.COPYFILE_EXCL);
        } catch (error) {
          if (error?.code !== "EEXIST") console.warn(`[Stock1] ${file} 每日備份略過：`, error.message);
        }
        const olds = (await readdir(dbBackupDir))
          .filter((name) => name.startsWith(`${prefix}-`) && /-\d{8}\.json$/.test(name))
          .sort();
        while (olds.length > DB_BACKUP_KEEP) {
          await unlink(join(dbBackupDir, olds.shift())).catch(() => {});
        }
      }
    } catch (error) {
      console.warn("[Stock1] 每日備份失敗（主資料不受影響）：", error.message);
    }
  }

  function saveDb(db) {
    return enqueueSave(db, false);
  }

  async function enqueueSave(db, fromMutation) {
    // 同步 bump 讓還原點可偵測 await 期間的任何 DB 寫入嘗試；失敗也保守使舊預覽失效。
    dbMutationEpoch += 1;
    const payload = `${JSON.stringify(db, null, 2)}\n`;
    if (fromMutation) nestedSave = true;
    dbSavePendingCount += 1;
    const operation = dbSaveQueue
      .then(async () => {
        saving = true;
        await mkdir(dataDir, { recursive: true });
        await backupDbDaily();
      })
      .then(() => writeFileAtomic(dbPath, payload));
    const tracked = operation.finally(() => {
      if (fromMutation) nestedSave = false;
      saving = false;
      dbSavePendingCount = Math.max(0, dbSavePendingCount - 1);
    });
    // 和 mutation queue 一樣，供後續排隊／shutdown 等待的 tail 必須永遠 fulfilled；
    // 本次 caller 仍會從 tracked 收到原始寫入錯誤。
    dbSaveQueue = tracked.then(() => undefined, () => undefined);
    try {
      await tracked;
    } catch (error) {
      // 啟動遷移／初始 admin 走的是直接 saveDb()，不經過 commitDbMutation 的
      // persistenceFailure()，所以那條路徑的失敗要在這裡記，否則 health 看不見。
      recordPersistenceFailure(error);
      throw error;
    }
    // 寫成功＝磁碟又能寫了，把警示收掉（不需要重啟才恢復）。
    lastSuccessAt = new Date().toISOString();
    clearPersistenceFailure();
  }

  // 壞檔恢復：主檔 JSON 壞掉（極端情況：舊版非原子寫入被斷電截斷）→
  // 把壞檔改名保留鑑識，改用最新備份；沒有備份才起空 DB。全程大聲警告、絕不靜默重建。
  async function recoverDbFromBackup(parseError) {
    const stamp = Date.now();
    const corruptPath = `${dbPath}.corrupt-${stamp}.json`;
    try {
      await rename(dbPath, corruptPath);
    } catch {
      // 改名失敗就原地留著，仍嘗試備份
    }
    const backups = await listDbBackupNames();
    while (backups.length) {
      const name = backups.pop(); // 從最新的備份開始試
      try {
        const restored = JSON.parse(await readFile(join(dbBackupDir, name), "utf8"));
        console.warn(
          `[Stock1] ⚠ 主資料庫 JSON 損壞（${parseError.message}）。壞檔已保留為 ${corruptPath}，` +
          `已改用備份 ${name} 繼續運作——備份日之後的變更（自選股/提醒/交易紀錄）需要手動補回。`
        );
        return restored;
      } catch {
        // 這份備份也壞了 → 試更舊的
      }
    }
    console.warn(
      `[Stock1] ⚠ 主資料庫 JSON 損壞（${parseError.message}）且沒有可用備份。壞檔已保留為 ${corruptPath}，` +
      `以空資料庫啟動——如需救回資料，請手動檢查該壞檔。`
    );
    return createEmptyDb();
  }

  // 依日期排序的每日備份檔名（新的在後）。恢復路徑與「主檔不見了」的偵測共用同一份判準。
  async function listDbBackupNames() {
    try {
      return (await readdir(dbBackupDir)).filter((name) => /^stock1-db-\d{8}\.json$/.test(name)).sort();
    } catch (error) {
      // 這個函式同時是「主檔不見了」的判準：只有目錄真的不存在才算沒有備份。
      // 權限／磁碟錯誤／backups 不是目錄若被吞成 []，會被當成第一次啟動而種下空 DB——
      // 正是 2026-07-27 那次修法要擋的情境。
      if (error?.code === "ENOENT") return [];
      throw error;
    }
  }

  async function readDatabase() {
    let dbCache;
    await mkdir(dataDir, { recursive: true });
    let recoveredFromCorruption = false;
    // 主檔不存在但**備份存在** ＝ 這不是第一次啟動，是主檔不見了。
    // 舊行為是直接起一個空 DB 並在下面立刻 saveDb 落盤，畫面上唯一的線索是
    // 「Created initial admin user "admin"」——讀起來就像第一次開機。
    // 而隔天 backupDbDaily 會把這個空 DB 複製成當天的還原點，14 天後好備份全部被輪替掉，
    // 交易帳本、自選股、共享備註全部永久消失。
    //
    // 觸發路徑不罕見：防毒隔離、OneDrive 衝突改名、使用者看到 corrupt 訊息後手動刪檔，
    // 或 corrupt → rename → saveDb 失敗 → 重跑。
    //
    // **刻意 fail-closed 而不是自動還原**：要用哪一份備份、備份日之後的變更怎麼辦，
    // 都是使用者才能決定的事；自動挑一份等於替他做了一個他不知情的選擇。
    // 沒有備份時才是真正的第一次啟動，照舊起空 DB。
    if (!existsSync(dbPath)) {
      const backups = await listDbBackupNames();
      if (backups.length) {
        throw new Error(
          `主資料庫 ${dbPath} 不存在，但 ${dbBackupDir} 裡有 ${backups.length} 份備份`
          + `（最新：${backups.at(-1)}）。這代表主檔遺失而不是第一次啟動，`
          + "為避免以空資料庫覆蓋掉備份，伺服器不會啟動。\n"
          + `  要還原：把 ${join(dbBackupDir, backups.at(-1))} 複製成 ${dbPath} 再啟動。\n`
          + `  確定要全新開始：先把 ${dbBackupDir} 移到別處（不要直接刪，那是你唯一的資料）。`,
        );
      }
    }
    if (existsSync(dbPath)) {
      // 讀檔 I/O 錯誤（EACCES/EIO/EBUSY/EISDIR…）不是 JSON 損壞：必須原錯誤 fail-closed，
      // 絕不能把檔案／目錄改名後再靜默回退備份或空 DB。
      const serialized = await readFile(dbPath, "utf8");
      try {
        dbCache = JSON.parse(serialized);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        dbCache = await recoverDbFromBackup(error);
        recoveredFromCorruption = true;
      }
    } else {
      dbCache = createEmptyDb();
    }
    return { db: dbCache, recoveredFromCorruption };
  }

  return Object.freeze({
    readDatabase, saveDb, commitDbMutation, skipDbMutation, writeFileAtomic,
    SIDECAR_BACKUPS, persistenceFailure, coarsePersistenceErrorCode,
    resetDailyBackupThrottleForTest, getDbMutationEpochForTest,
    get epoch() { return dbMutationEpoch; },
    get lastFailure() { return lastPersistenceFailure; },
    // 交易與主檔保存各自串行。交易呼叫 saveDb 時只算一次，原子寫入是同一次保存的子步驟。
    get status() {
      const pendingWrites = dbMutationPendingCount + dbSavePendingCount - Number(nestedSave);
      return {
        pendingWrites, preparing, saving, lastSuccessAt,
        queuedWrites: pendingWrites - Number(preparing) - Number(saving),
        auxiliaryFiles: atomicWriteQueues.size - Number(atomicWriteQueues.has(dbPath)),
      };
    },
    get pendingCount() { return dbSavePendingCount + dbMutationPendingCount + atomicWriteQueues.size; },
    pendingWrites() { return [dbMutationQueue, dbSaveQueue, ...atomicWriteQueues.values()]; },
  });
}
