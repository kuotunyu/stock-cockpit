import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { requireCurrentMutationAuth } from "./access-policy.mjs";

export function createBrokerCredentials({
  dataDir, appSecret, usingDefaultAppSecret, loadDb, commitDbMutation, closeFubonClient,
}) {
  const encryptionKey = scryptSync(appSecret, "stock1-broker-credentials-v1", 32);

  function maskSecret(value) {
    const text = String(value || "");
    if (!text) return "";
    if (text.length <= 4) return "*".repeat(text.length);
    return `${text.slice(0, 2)}***${text.slice(-2)}`;
  }

  function encryptJson(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return {
      version: "aes-256-gcm-v1",
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: encrypted.toString("base64"),
    };
  }

  function decryptJson(payload) {
    if (!payload?.iv || !payload?.tag || !payload?.data) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey, Buffer.from(payload.iv, "base64"));
    decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.data, "base64")),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8"));
  }

  // 憑證檔一律放在 DATA_DIR/certs/ 底下，DB 只存檔名。
  // 任意路徑會變成「本機檔案存在 oracle」（existsSync 對任何路徑回答有沒有），
  // Windows 上指到 \\攻擊者\share 還會讓伺服器主動對外發 SMB／NTLM 連線。
  const brokerCertDir = join(dataDir, "certs");
  const LEGACY_CERT_PATH_HINT = "這筆設定用的是舊版的完整路徑；請把憑證檔放到 .data/certs/ 並重新儲存（填檔名即可）。";

  function brokerCertFilePath(credentials) {
    const name = String(credentials?.certPath || "");
    // 舊格式存的是絕對路徑：不再跟著去讀（那正是 oracle），要求使用者重存。
    // 判斷要平台無關：Linux 的 path.basename 不把反斜線當分隔符，"C:\\fubon\\old.pfx" 會整串當檔名
    //（CI 在 Linux 跑，本機是 Windows——2026-09-05 CI 實際紅過一次）。
    if (!name || /[\\/]/.test(name) || /^[A-Za-z]:/.test(name) || name === "." || name === "..") return null;
    return join(brokerCertDir, name);
  }

  async function resolveBrokerCertPath(input) {
    const raw = String(input || "").trim();
    if (!raw) return { error: "需要憑證檔名（檔案放在 .data/certs/ 裡）。" };
    if (/^(\\\\|\/\/)/.test(raw) || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      return { error: "憑證檔不可是網路路徑或網址，請把 .pfx 放到 .data/certs/ 並填檔名。" };
    }
    const candidate = isAbsolute(raw) ? raw : join(brokerCertDir, raw);
    let certDirReal;
    try {
      certDirReal = await realpath(brokerCertDir);
    } catch {
      return { error: "找不到憑證資料夾 .data/certs/：請在伺服器資料目錄建立 certs，把 .pfx 放進去，再填檔名。" };
    }
    let fileReal;
    try {
      fileReal = await realpath(candidate);
    } catch {
      return { error: "在 .data/certs/ 裡找不到憑證檔。請確認檔案已放到伺服器資料目錄的 certs 資料夾，欄位填檔名即可。" };
    }
    const rel = relative(certDirReal, fileReal);
    if (!rel || rel.startsWith("..") || isAbsolute(rel) || rel.includes(sep) || rel.includes("/")) {
      return { error: "憑證檔必須直接放在 .data/certs/ 裡（不可在子資料夾或其他位置）。" };
    }
    return { fileName: basename(fileReal) };
  }

  function safeBrokerCredentialStatus(credentials, savedPayload) {
    const certFile = brokerCertFilePath(credentials);
    let certPathExists;
    try {
      certPathExists = Boolean(certFile) && existsSync(certFile);
    } catch {
      certPathExists = false;
    }
    return {
      configured: Boolean(credentials),
      provider: credentials?.provider || "fubon",
      providerLabel: "富邦新一代 API",
      username: credentials?.personalId ? maskSecret(credentials.personalId) : "",
      certPathSet: Boolean(credentials?.certPath),
      certPathExists,
      certPathHint: credentials?.certPath && !certFile ? LEGACY_CERT_PATH_HINT : "",
      // 沒設 APP_SECRET 時派生金鑰是公開 repo 裡寫死的，UI 要能說「這等同明文」。
      weakEncryption: usingDefaultAppSecret,
      updatedAt: savedPayload?.updatedAt || "",
    };
  }

  async function getUserBrokerCredentials(userId) {
    const db = await loadDb();
    const saved = db.brokerCredentials?.[userId];
    if (!saved?.encrypted) return { credentials: null, saved: null };
    try {
      return { credentials: decryptJson(saved.encrypted), saved };
    } catch (error) {
      return { credentials: null, saved: { ...saved, decryptError: error.message } };
    }
  }

  async function getBrokerSettingsStatus(userId) {
    const { credentials, saved } = await getUserBrokerCredentials(userId);
    if (!credentials) {
      return {
        ok: true,
        configured: false,
        provider: "fubon",
        providerLabel: "富邦新一代 API",
        status: saved?.decryptError ? "credential_error" : "not_configured",
        error: saved?.decryptError || "",
        certPathHint: "",
        weakEncryption: usingDefaultAppSecret,
        updatedAt: saved?.updatedAt || "",
      };
    }
    return {
      ok: true,
      status: "configured",
      ...safeBrokerCredentialStatus(credentials, saved),
    };
  }

  async function saveBrokerSettings(auth, input) {
    if (usingDefaultAppSecret) {
      throw Object.assign(
        new Error("尚未設定 APP_SECRET，券商憑證會以公開的預設金鑰加密（等同明文）。請先執行 npm run secret，把結果寫進 .env 的 APP_SECRET 後重啟伺服器，再儲存。"),
        { status: 400, code: "BROKER_SECRET_REQUIRED" },
      );
    }
    const provider = "fubon";
    const certResolved = await resolveBrokerCertPath(input.certPath);
    if (certResolved.error) {
      throw Object.assign(new Error(certResolved.error), { status: 400, code: "BROKER_CERT_PATH_INVALID" });
    }
    const credentials = {
      provider,
      personalId: String(input.personalId || "").trim(),
      password: String(input.password || ""),
      certPath: certResolved.fileName,
      certPassword: String(input.certPassword || ""),
      apiKey: String(input.apiKey || "").trim(),
      apiSecret: String(input.apiSecret || ""),
    };
    if (!credentials.personalId || !credentials.password || !credentials.certPassword) {
      throw new Error("富邦 API 設定不完整：需要身分證字號、登入密碼、憑證檔名與憑證密碼。");
    }

    const now = new Date().toISOString();
    const userId = await commitDbMutation((db) => {
      const { user: currentUser } = requireCurrentMutationAuth(db, auth);
      db.brokerCredentials ||= {};
      db.brokerCredentials[currentUser.id] = {
        provider,
        encrypted: encryptJson(credentials),
        updatedAt: now,
      };
      return currentUser.id;
    });
    await closeFubonClient(userId);
    return getBrokerSettingsStatus(userId);
  }

  async function deleteBrokerSettings(auth) {
    const userId = await commitDbMutation((db) => {
      const { user: currentUser } = requireCurrentMutationAuth(db, auth);
      db.brokerCredentials ||= {};
      delete db.brokerCredentials[currentUser.id];
      return currentUser.id;
    });
    await closeFubonClient(userId);
    return getBrokerSettingsStatus(userId);
  }


  return {
    encryptJson, decryptJson, brokerCertFilePath, resolveBrokerCertPath, safeBrokerCredentialStatus,
    getUserBrokerCredentials, getBrokerSettingsStatus, saveBrokerSettings, deleteBrokerSettings,
  };
}
