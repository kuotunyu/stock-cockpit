// 每個服務或獨立備份程序各自持有一組租約。失去端點時同步通知服務停止寫入。
import { createServer as createNetServer } from "node:net";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export function createWriterLease({ dataDir, dbPath, dbBackupDir, appVersion, serviceActive, onLeaseLost }) {
  let backupSourceLeaseActive = false;
  let dataDirLeaseServer = null;
  let backupDirLeaseServer = null;
  let sidecarLeaseServers = [];
  let dbPathLeaseServers = [];
  let leasedCanonicalDataDir = "";
  let leasedCanonicalBackupDir = "";
  let dataDirLeasePromise = null;
  let dataDirLeaseRequired = false;
  let dataDirLeaseHealthy = false;

  function buildWriterLeaseEndpoint(canonicalPath) {
    const identity = process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath;
    const digest = createHash("sha256").update(identity, "utf8").digest("hex");
    if (process.platform === "win32") return `\\\\.\\pipe\\stock1-data-${digest}`;
    // Linux abstract socket 與 Windows named pipe 都由 OS 持有，程序 crash 後不會留下 stale lock。
    if (process.platform === "linux") return `\0stock1-data-${digest}`;
    // 其他平台退到 deterministic loopback lease；碰撞時寧可拒絕啟動，不冒雙 writer 風險。
    return { host: "127.0.0.1", port: 30000 + (Number.parseInt(digest.slice(0, 8), 16) % 20000) };
  }

  function isPathInside(parentPath, candidatePath) {
    const rel = relative(parentPath, candidatePath);
    return Boolean(rel) && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  }

  function writerPathIdentity(value) {
    return process.platform === "win32" ? String(value).toLowerCase() : String(value);
  }

  async function validateDbPathWithinDataDir(canonicalDataDir, canonicalBackupDir = "") {
    const absoluteDbPath = resolve(dbPath);
    const absoluteDbParent = dirname(absoluteDbPath);
    let canonicalDbParent;
    try {
      canonicalDbParent = await realpath(absoluteDbParent);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      // saveDb 本來只建立 DATA_DIR；自訂 DB_PATH 的父目錄必須事先存在，避免驗證階段
      // 沿著 symlink 在 DATA_DIR 外意外建立目錄。
      throw Object.assign(
        new Error("[Stock1] DB_PATH_PARENT_MISSING：自訂 DB_PATH 的父目錄不存在。"),
        { code: "DB_PATH_PARENT_MISSING" },
      );
    }
    // 原子 rename 寫入的是「父目錄 canonical 化後的這個 directory entry」，不是既有 symlink
    // 所指向的 inode；resource lease 也必須鎖同一個實際寫入目標。
    const canonicalDbPath = resolve(canonicalDbParent, basename(absoluteDbPath));
    const canonicalDataKey = writerPathIdentity(canonicalDataDir);
    const canonicalDbKey = writerPathIdentity(canonicalDbPath);
    if (!isPathInside(canonicalDataKey, canonicalDbKey)) {
      throw Object.assign(
        new Error("[Stock1] DB_PATH_OUTSIDE_DATA_DIR：DB_PATH 必須位於目前 DATA_DIR 內，避免繞過單一 writer lease。"),
        { code: "DB_PATH_OUTSIDE_DATA_DIR" },
      );
    }

    const relativeDbSegments = relative(canonicalDataKey, canonicalDbKey).split(sep).filter(Boolean);
    const canonicalBackupKey = canonicalBackupDir ? writerPathIdentity(canonicalBackupDir) : "";
    const reservedBasenames = new Set([
      "fundamentals-cache.json",
      "fundamentals-cache.json.tmp",
      "risk-cache.json",
      "risk-cache.json.tmp",
      "surveillance-history.json",
      "surveillance-history.json.tmp",
    ]);
    if (
      (canonicalBackupKey && (canonicalDbKey === canonicalBackupKey || isPathInside(canonicalBackupKey, canonicalDbKey)))
      || relativeDbSegments.includes("backups")
      || relativeDbSegments.some((segment) => reservedBasenames.has(segment))
    ) {
      throw Object.assign(
        new Error("[Stock1] DB_PATH_RESERVED：DB_PATH 任一層級都不可與 backups 或持久化 sidecar／暫存檔共用名稱。"),
        { code: "DB_PATH_RESERVED" },
      );
    }

    try {
      const info = await lstat(absoluteDbPath);
      if (info.isSymbolicLink()) {
        throw Object.assign(
          new Error("[Stock1] DB_PATH_SYMLINK_UNSAFE：主資料庫檔不可使用 symbolic link。"),
          { code: "DB_PATH_SYMLINK_UNSAFE" },
        );
      }
      if (!info.isFile()) {
        throw Object.assign(
          new Error("[Stock1] DB_PATH_NOT_FILE：既有 DB_PATH 必須是一般檔案。"),
          { code: "DB_PATH_NOT_FILE" },
        );
      }
      if (Number(info.nlink) > 1) {
        throw Object.assign(
          new Error("[Stock1] DB_PATH_HARDLINK_UNSAFE：主資料庫檔不可有多個 hard link。"),
          { code: "DB_PATH_HARDLINK_UNSAFE" },
        );
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    return canonicalDbPath;
  }

  function listenWriterLease(lease, endpoint) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        lease.off("error", onError);
        lease.off("listening", onListening);
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      const onListening = () => {
        cleanup();
        resolve();
      };
      lease.once("error", onError);
      lease.once("listening", onListening);
      try {
        if (typeof endpoint === "string") lease.listen(endpoint);
        else lease.listen({ ...endpoint, exclusive: true });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  function closeWriterLeaseServer(lease) {
    if (!lease?.listening) return Promise.resolve();
    return new Promise((resolveClose, rejectClose) => {
      lease.close((error) => {
        if (error && error.code !== "ERR_SERVER_NOT_RUNNING") rejectClose(error);
        else resolveClose();
      });
    });
  }

  async function acquireDataDirParentGuard(parentPath) {
    const endpoint = buildWriterLeaseEndpoint(parentPath);
    for (let attempt = 0; ; attempt += 1) {
      const lease = createNetServer((socket) => {
        socket.end(`${JSON.stringify({ app: "Stock1", pid: process.pid, version: appVersion, resource: "DATA_DIR parent guard" })}\n`);
      });
      try {
        await listenWriterLease(lease, endpoint);
        return lease;
      } catch (error) {
        if (error?.code !== "EADDRINUSE" || attempt >= 5) {
          if (error?.code === "EADDRINUSE") {
            throw Object.assign(
              new Error(`[Stock1] DATA_DIR_IN_USE：DATA_DIR 的父路徑目前由另一個 Stock1 writer 使用：${parentPath}`),
              { code: "DATA_DIR_IN_USE", cause: error },
            );
          }
          throw error;
        }
        // Sibling DATA_DIR startups may briefly share a parent guard. Retry the
        // short transient case; a real owner remains bound and fails closed.
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 10 * (2 ** attempt)));
      }
    }
  }

  async function validateBackupWriterEntries(canonicalBackupDir) {
    if (!existsSync(canonicalBackupDir)) return;
    const writerName = /^stock1-(?:db-\d{8}|pre-restore-.+)\.json(?:\.tmp)?$/i;
    for (const name of await readdir(canonicalBackupDir)) {
      if (!writerName.test(name)) continue;
      const info = await lstat(join(canonicalBackupDir, name));
      if (info.isSymbolicLink() || !info.isFile() || Number(info.nlink) > 1) {
        throw Object.assign(
          new Error(`[Stock1] BACKUP_ENTRY_UNSAFE：備份 writer 路徑必須是單一名稱的一般檔案：${name}`),
          { code: "BACKUP_ENTRY_UNSAFE" },
        );
      }
    }
  }

  async function validateFixedWriterEntries(paths) {
    for (const path of paths) {
      let info;
      try {
        info = await lstat(path);
      } catch (error) {
        if (error?.code === "ENOENT") continue;
        throw error;
      }
      if (info.isSymbolicLink() || !info.isFile() || Number(info.nlink) > 1) {
        throw Object.assign(
          new Error(`[Stock1] WRITER_ENTRY_UNSAFE：固定 writer 路徑若已存在，必須是單一名稱的一般檔案：${path}`),
          { code: "WRITER_ENTRY_UNSAFE" },
        );
      }
    }
  }

  function attachWriterLeaseFailStop(lease, resourceLabel, isCurrentLease) {
    const failStop = (error) => {
      if (!isCurrentLease() || !dataDirLeaseHealthy) return;
      dataDirLeaseHealthy = false;
      onLeaseLost(resourceLabel, error);
    };
    lease.on("error", failStop);
    lease.once("close", () => failStop(new Error(`${resourceLabel} lease endpoint closed unexpectedly`)));
  }

  async function canonicalizeProspectivePath(value) {
    const absolutePath = resolve(value);
    try {
      await lstat(absolutePath);
      return realpath(absolutePath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }

    // Only the DATA_DIR leaf may be created. Requiring its immediate parent to
    // exist prevents `writer-file.tmp/child` from turning another instance's
    // not-yet-created writer resource into a directory before exact-path leases
    // can collide.
    const parentPath = dirname(absolutePath);
    let canonicalParent;
    try {
      canonicalParent = await realpath(parentPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      throw Object.assign(
        new Error("[Stock1] DATA_DIR_PARENT_MISSING：DATA_DIR 的上一層目錄必須先建立。"),
        { code: "DATA_DIR_PARENT_MISSING" },
      );
    }
    const parentInfo = await lstat(canonicalParent);
    if (!parentInfo.isDirectory()) {
      throw Object.assign(
        new Error("[Stock1] DATA_DIR_PARENT_NOT_DIRECTORY：DATA_DIR 的上一層必須是目錄。"),
        { code: "DATA_DIR_PARENT_NOT_DIRECTORY" },
      );
    }
    return resolve(canonicalParent, basename(absolutePath));
  }

  function acquireDataDirLease() {
    if (
      dataDirLeaseServer?.listening
      && backupDirLeaseServer?.listening
      && sidecarLeaseServers.length === 6
      && sidecarLeaseServers.every((lease) => lease.listening)
    ) return Promise.resolve({
      canonicalDataDir: leasedCanonicalDataDir,
      canonicalBackupDir: leasedCanonicalBackupDir,
    });
    if (dataDirLeasePromise) return dataDirLeasePromise;
    const operation = (async () => {
      dataDirLeaseRequired = true;
      dataDirLeaseHealthy = true;
      let parentGuardLease = null;
      const acquireResource = async (resource) => {
        const endpoint = buildWriterLeaseEndpoint(resource.path);
        const lease = createNetServer((socket) => {
          socket.end(`${JSON.stringify({ app: "Stock1", pid: process.pid, version: appVersion, resource: resource.label })}\n`);
        });
        try {
          await listenWriterLease(lease, endpoint);
        } catch (error) {
          if (error?.code === "EADDRINUSE") {
            throw Object.assign(
              new Error(`[Stock1] DATA_DIR_IN_USE：已有另一個 Stock1 程序正在使用資料資源 ${resource.path}。請先關閉舊程序再重試。`),
              { code: "DATA_DIR_IN_USE", cause: error },
            );
          }
          throw error;
        }
        resource.assign(lease);
        attachWriterLeaseFailStop(lease, resource.label, () => (
          dataDirLeaseServer === lease
          || backupDirLeaseServer === lease
          || sidecarLeaseServers.includes(lease)
        ));
      };
      try {
        // 先由最近既存父目錄推導 identity 並取得 lease，之後才 mkdir；被拒絕的 contender
        // 因此不能先把 owner 的 DB .tmp／sidecar file path 毒化成目錄。
        const prospectiveDataDir = await canonicalizeProspectivePath(dataDir);
        const prospectiveParent = dirname(prospectiveDataDir);
        if (writerPathIdentity(prospectiveParent) !== writerPathIdentity(prospectiveDataDir)) {
          parentGuardLease = await acquireDataDirParentGuard(prospectiveParent);
        }
        await acquireResource({
          path: prospectiveDataDir,
          label: "DATA_DIR",
          assign: (lease) => { dataDirLeaseServer = lease; },
        });
        await mkdir(dataDir, { recursive: true });
        const canonicalDataDir = await realpath(dataDir);
        if (writerPathIdentity(canonicalDataDir) !== writerPathIdentity(prospectiveDataDir)) {
          throw Object.assign(new Error("DATA_DIR 在 writer lease 建立期間改變 canonical identity"), {
            code: "DATA_DIR_IDENTITY_CHANGED",
          });
        }
        leasedCanonicalDataDir = canonicalDataDir;
        await closeWriterLeaseServer(parentGuardLease);
        parentGuardLease = null;

        const absoluteBackupDir = resolve(dbBackupDir);
        const expectedCanonicalBackupDir = resolve(canonicalDataDir, "backups");
        let backupEntry = null;
        try {
          backupEntry = await lstat(absoluteBackupDir);
        } catch (error) {
          if (error?.code !== "ENOENT") throw error;
        }
        let canonicalBackupDir = expectedCanonicalBackupDir;
        if (backupEntry) {
          try {
            canonicalBackupDir = await realpath(absoluteBackupDir);
          } catch (error) {
            if (error?.code !== "ENOENT" || !backupEntry.isSymbolicLink()) throw error;
            throw Object.assign(
              new Error("[Stock1] BACKUP_DIR_ALIAS_UNSAFE：backups 不可使用懸空的 symbolic link 或 junction alias。"),
              { code: "BACKUP_DIR_ALIAS_UNSAFE" },
            );
          }
        }
        if (!isPathInside(writerPathIdentity(canonicalDataDir), writerPathIdentity(canonicalBackupDir))) {
          throw Object.assign(
            new Error("[Stock1] BACKUP_DIR_OUTSIDE_DATA_DIR：backups 必須位於目前 DATA_DIR 內。"),
            { code: "BACKUP_DIR_OUTSIDE_DATA_DIR" },
          );
        }
        if (writerPathIdentity(canonicalBackupDir) !== writerPathIdentity(expectedCanonicalBackupDir)) {
          throw Object.assign(
            new Error("[Stock1] BACKUP_DIR_ALIAS_UNSAFE：backups 不可使用 symbolic link 或 junction alias。"),
            { code: "BACKUP_DIR_ALIAS_UNSAFE" },
          );
        }
        if (backupEntry && !(await lstat(canonicalBackupDir)).isDirectory()) {
          throw Object.assign(
            new Error("[Stock1] BACKUP_DIR_NOT_DIRECTORY：backups 路徑必須是目錄。"),
            { code: "BACKUP_DIR_NOT_DIRECTORY" },
          );
        }
        leasedCanonicalBackupDir = canonicalBackupDir;

        const canonicalSidecarResources = [
          "fundamentals-cache.json",
          "risk-cache.json",
          "surveillance-history.json",
        ].flatMap((name) => {
          const target = resolve(canonicalDataDir, name);
          return [target, `${target}.tmp`];
        });
        const remainingResources = [
          { path: canonicalBackupDir, label: "DATA_DIR backups", assign: (lease) => { backupDirLeaseServer = lease; } },
          ...canonicalSidecarResources.map((path) => ({
            path,
            label: "sidecar",
            assign: (lease) => { sidecarLeaseServers.push(lease); },
          })),
        ];
        for (const resource of remainingResources) await acquireResource(resource);
        await validateFixedWriterEntries(canonicalSidecarResources);
        await validateBackupWriterEntries(canonicalBackupDir);

        if (
          !dataDirLeaseServer?.listening
          || !backupDirLeaseServer?.listening
          || sidecarLeaseServers.length !== 6
          || sidecarLeaseServers.some((lease) => !lease.listening)
          || !dataDirLeaseHealthy
        ) {
          throw Object.assign(new Error("DATA_DIR resource leases 未完整建立"), { code: "DATA_DIR_LEASE_LOST" });
        }
        return { canonicalDataDir, canonicalBackupDir };
      } catch (error) {
        await closeWriterLeaseServer(parentGuardLease).catch((guardError) => {
          console.error("[Stock1] 啟動失敗後釋放 DATA_DIR parent guard 失敗：", guardError);
        });
        await releaseDataDirLease().catch((releaseError) => {
          console.error("[Stock1] 啟動失敗後釋放部分 DATA_DIR leases 失敗：", releaseError);
        });
        throw error;
      }
    })();
    const tracked = operation.finally(() => {
      if (dataDirLeasePromise === tracked) dataDirLeasePromise = null;
    });
    dataDirLeasePromise = tracked;
    return tracked;
  }

  async function acquireDbPathLeases(canonicalDbPath) {
    if (dbPathLeaseServers.length && dbPathLeaseServers.every((lease) => lease.listening)) return;
    // 主檔與原子寫入 temp 都是實際資源；固定順序取得，避免 A 的 temp 成為 B 主檔。
    const resources = [canonicalDbPath, `${canonicalDbPath}.tmp`]
      .sort((left, right) => writerPathIdentity(left).localeCompare(writerPathIdentity(right)));
    for (const resourcePath of resources) {
      // 所有 filesystem writer 共用 data namespace，讓「A 的 file/tmp = B 的 DATA_DIR」也會碰撞。
      const endpoint = buildWriterLeaseEndpoint(resourcePath);
      const lease = createNetServer((socket) => {
        socket.end(`${JSON.stringify({ app: "Stock1", pid: process.pid, version: appVersion, resource: "DB_PATH" })}\n`);
      });
      try {
        await listenWriterLease(lease, endpoint);
      } catch (error) {
        if (error?.code === "EADDRINUSE") {
          throw Object.assign(
            new Error(`[Stock1] DB_PATH_IN_USE：已有另一個 Stock1 程序正在使用主資料庫資源 ${resourcePath}。請先關閉舊程序再重試。`),
            { code: "DB_PATH_IN_USE", cause: error },
          );
        }
        throw error;
      }
      dbPathLeaseServers.push(lease);
      attachWriterLeaseFailStop(lease, "DB_PATH", () => dbPathLeaseServers.includes(lease));
    }
    await validateFixedWriterEntries(resources);
    if (
      !dataDirLeaseServer?.listening
      || !backupDirLeaseServer?.listening
      || sidecarLeaseServers.length !== 6
      || sidecarLeaseServers.some((lease) => !lease.listening)
      || !dataDirLeaseHealthy
    ) {
      throw Object.assign(new Error("DATA_DIR writer lease 在 DB_PATH resource leases 建立期間失效"), {
        code: "DATA_DIR_LEASE_LOST",
      });
    }
  }

  // 整機備份專用：只取得與 server 相同的 writer leases，不載入／遷移／保存 DB。
  // 必須由獨立 CLI 程序使用，不能借用運作中 server 的租約再釋放它。
  async function acquireBackupSourceLease() {
    if (backupSourceLeaseActive || dataDirLeaseServer || dataDirLeasePromise || serviceActive()) {
      throw Object.assign(new Error("備份必須使用獨立且未啟動服務的程序"), { code: "BACKUP_LEASE_CONTEXT" });
    }
    backupSourceLeaseActive = true;
    try {
      if (!(await lstat(await realpath(dataDir))).isDirectory()) {
        throw Object.assign(new Error("DATA_DIR 必須是既有目錄"), { code: "BACKUP_DATA_DIR_INVALID" });
      }
      const paths = await acquireDataDirLease();
      const canonicalDbPath = await validateDbPathWithinDataDir(paths.canonicalDataDir, paths.canonicalBackupDir);
      await acquireDbPathLeases(canonicalDbPath);
      let released = false;
      return {
        ...paths,
        canonicalDbPath,
        assertHealthy() {
          const leases = [dataDirLeaseServer, backupDirLeaseServer, ...sidecarLeaseServers, ...dbPathLeaseServers];
          if (!dataDirLeaseHealthy || leases.length !== 10 || leases.some((lease) => !lease?.listening)) {
            throw Object.assign(new Error("備份期間 writer lease 已失效"), { code: "DATA_DIR_LEASE_LOST" });
          }
        },
        async release() {
          if (released) return;
          released = true;
          try { await releaseDataDirLease(); }
          finally { backupSourceLeaseActive = false; }
        },
      };
    } catch (error) {
      try { await releaseDataDirLease(); }
      finally { backupSourceLeaseActive = false; }
      throw error;
    }
  }

  async function releaseDataDirLease() {
    const leases = [...dbPathLeaseServers].reverse();
    leases.push(...[...sidecarLeaseServers].reverse());
    if (backupDirLeaseServer) leases.push(backupDirLeaseServer);
    if (dataDirLeaseServer) leases.push(dataDirLeaseServer);
    dbPathLeaseServers = [];
    sidecarLeaseServers = [];
    leasedCanonicalDataDir = "";
    leasedCanonicalBackupDir = "";
    backupDirLeaseServer = null;
    dataDirLeaseServer = null;
    dataDirLeaseRequired = false;
    dataDirLeaseHealthy = false;
    const results = await Promise.allSettled(leases.map((lease) => {
      if (!lease?.listening) return Promise.resolve();
      return new Promise((resolve, reject) => {
        lease.close((error) => {
          if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error);
          else resolve();
        });
      });
    }));
    const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failures.length) throw new AggregateError(failures, "writer leases 釋放失敗");
  }

  return Object.freeze({
    acquireDataDirLease, validateDbPathWithinDataDir, acquireDbPathLeases,
    acquireBackupSourceLease, releaseDataDirLease,
    get backupActive() { return backupSourceLeaseActive; },
    get required() { return dataDirLeaseRequired; },
    canWrite() { return !dataDirLeaseRequired || dataDirLeaseHealthy; },
  });
}
