# 安裝後的使用與維護

[回到首頁](../README.md) · [第一次啟動](../README.md#快速開始) · [測試指南](../tests/README.md)

以下指令都在專案根目錄執行。若要更換主機或更新程式，請先確認目前使用的資料目錄與備份位置。

- [Windows 啟動與停止](#windows-啟動與停止)
- [更新到最新版](#更新到最新版)
- [同一個 Wi-Fi 的手機與平板](#區域網路看盤)
- [整機備份與還原](#整機備份與還原) · [個人計畫與備份](#個人交易計畫與可攜備份)
- [部署到 Zeabur](#部署到-zeabur) · [環境變數](#環境變數與部署設定)

## Windows 啟動與停止

Windows 也可以直接雙擊專案根目錄的 **`start.bat`**，把它「傳送到 → 桌面（建立捷徑）」就不用每次開終端機。啟動器先檢查 runtime Node 範圍（22.13 以上的 22.x 或 24+）、lock 與已安裝 runtime 套件。缺套件、檔案消失或 lock 更新時以 `npm ci` 修復；一般使用只安裝 runtime 套件，原本已有開發套件時則保留開發安裝。開發／測試的 jsdom Node 要求仍較高。

想讓它在登入 Windows 時自己開、掛了自己回來（伺服器沒開的交易日不會有收盤快照）：在 PowerShell 跑一次 `powershell -ExecutionPolicy Bypass -File scripts/register-autostart.ps1`。它登記工作排程「Stock1-server」：登入時以無視窗方式（`conhost --headless`）啟動 `scripts/stock1-watchdog.ps1` 常駐，每 10 分鐘看一次伺服器埠，沒在監聽就在背景重新啟動 `server.mjs`（當機會在 10 分鐘內拉回來），登記完也立刻啟動一次。伺服器與守門都沒有視窗，訊息都寫在 `DATA_DIR/logs/server-YYYYMMDD.log`（保留 14 天；`LOG_FILE=off` 可關）。暫停用 `-Stop`（下次登入自動恢復），移除自動啟動用 `-Unregister`。這是「登入才啟動」，電腦關機時仍不會採集。要更新程式：`git pull` 後在同一行指令後面加 `-Restart` 再跑一次，它會等伺服器手上的寫入落盤、停掉舊的，再用新程式啟動。

`start.bat` 透過 `scripts/start-local.mjs` 啟動真正的 `server.mjs`，載入 `.env`，等本次子程序的 IPC 與 `/api/health` 身份都確認 ready 才開瀏覽器，使用實際綁定埠（含自訂 `PORT`）。port 已被使用、初始化或安裝失敗會保留錯誤訊息，不會把另一個服務當成啟動成功。Ctrl+C 或關閉啟動器會停止子程序；正常關閉會排空寫入並釋放資料租約。強制終止或作業系統強制關窗仍不保證完成尚未落盤的工作。

## 更新到最新版

```powershell
git pull --ff-only
npm install
```

更新程式前先停止原伺服器並等待完整結束，更新完成後再啟動；Node 不會熱載。只改前端時，瀏覽器 **Ctrl+F5** 即可。

### 背景工作與主檔保存

展開「更多 → 資料來源 → 保存與正式採集狀態」，按「重新查詢狀態」查看當下快照。查詢不會試寫磁碟。

| 看到的狀態 | 怎麼判讀 |
| --- | --- |
| 背景工作執行中，主檔無待處理變更 | 可能正在查行情。工作結束後仍可能產生寫入。 |
| 正在處理變更、排隊中 | 檢查中的草稿可能被拒絕或略過。待處理數無法推算有多少資料尚未寫入。 |
| 正在保存主檔 | 包含建立目錄、每日備份和原子寫入。若剛做完變更，等操作回應再匯出。 |
| 保存受阻 | 先核對上次成功時間與失敗代碼，再檢查磁碟空間和權限。修復後，下一次主檔成功保存才會清除警示。之前失敗的操作仍需核對。 |

`/api/health` 與 `/api/operational-status` 的 `persistence.pendingWrites` 現在只計主檔作業，每筆只算一次，等於 `queuedWrites` 加上正在處理的 `preparing` 與正在保存的 `saving`。背景工作、股利作業與正在寫入的附屬檔案可能重疊，請勿加總。`lastSuccessAt` 只記錄本次啟動後成功保存主檔的時間，重啟後為空。

**停止服務前**，舊版腳本若依賴 `pendingWrites` 歸零，請改查 `drainPending`。這是瞬間觀察值，仍需正常關閉伺服器，等待背景工作和衍生寫入一起排空。

正式零訊號仍是成功發布；尚無採集證據的原因保持未知，背景補驗受阻不會撤銷已發布清單。待補按全部保存版本的份／筆／批分列，包含尚未到期的觀察；查詢本身不重新選股或啟動補驗。

後端在載入時記錄來源指紋和當時的 Git commit 與工作樹狀態。指紋涵蓋 `server.mjs`、`portfolio-risk.js`、`verification-evidence.mjs`、`verification-policy.mjs`、`stable-json.mjs`、`date-utils.mjs`、`cache-utils.mjs`、`broker-stream.mjs`、`package.json`、`package-lock.json`。只更新日期或發布規則也會提示重啟。

指紋不涵蓋環境設定、實際安裝的套件內容或 V8 bytecode。載入期間若同時修改檔案，各檔可能來自不同版本。工作樹有變更、無 Git 或 Git 狀態未知時，commit 無法精確代表全部來源。GitHub 比對以啟動時的 commit 為起點，磁碟或本分頁仍可能停在其他版本。

前端 `APP_SHELL_VERSION` 是載入 `app.js` 時固定的外殼發行宣告：伺服器送出 `app.js` 與 `sw.js` 時，把原始碼裡的佔位字串換成「所有外殼資產內容雜湊」（`stock1-shell-` 加 12 碼），任何一個外殼資產改了版本就換、Service Worker 快取名跟著換；維護 HTML／CSS／JS 不需要再手動遞增版號。啟動器的 runtime 安裝 stamp 同樣不是完整性認證：它比對 lock metadata、套件版本／入口與實際檔案清單及大小；不替代 npm tarball integrity 或安全稽核。

## 區域網路看盤

先在 `.env` 設好強度足夠的密碼與密鑰（對外開放時伺服器會強制檢查，沒設就拒絕啟動），再用 LAN 模式啟動：

若尚未建立 `.env`，先複製範本，保留既有 `.env` 的設定：

```powershell
Copy-Item .env.example .env
npm run secret
```

`npm run secret` 會印一組隨機字串，貼到 `.env` 的 `APP_SECRET=` 後面；`ADMIN_PASSWORD` 也需設定至少 12 字元的強密碼。範本裡的 `HOST=127.0.0.1` 要刪掉（或改成 `HOST=0.0.0.0`），否則手機連不到。

如果之前已經用本機模式啟動過，改 `HOST` 之前先用 `npm start` 登入，到「更多 → 帳號管理」把預設密碼改掉；只設 `ADMIN_PASSWORD` 不會換掉既有帳號的密碼。只要還有帳號沒改掉預設密碼，伺服器就會拒絕以 LAN 模式啟動。

改好後，停止原本的伺服器並等它完全結束後，再執行：

```powershell
npm run start:lan
```

`HOST` 沒有設定時，LAN 啟動會用 `0.0.0.0`；已設定就照設定值。啟動時會印出手機網址。第一次啟動時 Windows 防火牆可能要求允許存取。

> LAN 模式是純 http：同一個 Wi-Fi 上的任何裝置都能攔到流量，包括登入密碼與 cookie。只在自己信任的網路（家裡）用；咖啡廳、公司 Wi-Fi 不要開。

> PWA 的「加到主畫面」需要 HTTPS（`localhost` 例外），所以純 http 的區域網路位址只能用瀏覽器開。想要完整 PWA 體驗得自備憑證或走 Tailscale 之類的方案。

## 整機備份與還原

「更多 → 個人資料備份」匯出本人資料，適合帳號搬移；以下 CLI 是整機備份，包含所有帳號、帳本、計畫、正式發布 identity、pending／final 前向證據，以及基本面與處置歷史。每日 `.data/backups/` 與主檔在同一顆硬碟，只能防部分檔案損壞；異地包請放雲端同步資料夾、外接硬碟或 NAS。

先停止原 Stock1 服務，等程序完整結束，再以**相同工作目錄與 DATA_DIR／DB_PATH 設定**執行：

```powershell
npm run backup "D:\OneDrive\stock1-backup"
```

`npm run backup` 載入 `.env`；命令列目標優先於 `STOCK1_BACKUP_DIR`，不會自動記住。直接 `node scripts/backup.mjs` 時，DATA_DIR／DB_PATH 必須由環境提供（僅 APP_SECRET 保留讀 `.env` 的備援）。自訂 DB_PATH 必須在 canonical DATA_DIR 內且父目錄已存在；CLI 會顯示實際解析路徑。包內 `stock1-db.json` 永遠是該現役主檔，不能憑包內檔名推定原主檔路徑。

備份全程持有與 server 相同的 writer leases；服務仍在執行或備份中重啟服務會明確拒絕。這是**停止寫入後的一致備份**，不提供熱備份。每次先寫入唯一 `.stock1-backup-incomplete-*` 暫存目錄，JSON、長度、SHA-256 與 manifest 全部核對後，才 rename 發布 `stock1-backup-日期時間-UUID` 成功包。失敗不覆寫或輪替舊包；只輪替已驗證的新格式成功包，保留最新 30 份；與現役 canonical DATA_DIR 重疊的目錄永遠排除，不計入這 30 份。異常中斷殘留的 incomplete 目錄不是成功包。

`manifest.json` 記錄格式版本、時間、stopped-writer 一致性、檔案清單與 hash、是否剝除券商憑證，不記錄密鑰或來源私密路徑。弱／未設定 APP_SECRET 時移除券商憑證；強密鑰時保留加密內容，**APP_SECRET 與券商憑證檔須另行安全保管**，不在此包內。風險 last-good 快取與同地 backups 不收錄；基本面歷史不可重建，必須保留。

放在雲端（Zeabur）時拿不到磁碟與 shell，改用 App 內的**整機匯出**：admin 登入後到「更多 → 帳號管理 → 整機匯出」下載一個 JSON（同樣三個檔、逐檔附長度與 sha256；逐檔讀取已提交的內容，跨檔時間點可能不同。若匯出期間有主檔作業，請核對最新變更，必要時等保存完成再下載。單純背景查詢不會提示重新下載）。拆回檔案（路徑用斜線或反斜線都可以）：

```powershell
node scripts/unpack-machine-export.mjs "D:/下載/stock1-machine-export-….json" "D:/stock1-restore/2026-09-13"
```

拆出來的資料夾含三個 JSON 與 manifest.json，之後照下面的還原流程從第 3 步接上（不適用 `--verify`，拆檔時已逐檔核對雜湊）。

還原流程：

1. 停止原服務，等程序完整結束；保留原 DATA_DIR 與設定作為回復點。
2. 驗證選中的完整包：`node scripts/backup.mjs --verify "D:\OneDrive\stock1-backup\選中的成功包"`。驗證失敗先中止。舊 `stock1-backup-YYYYMMDD-HHMM` 包仍可辨識和讀取，但只有 JSON 解析檢查，沒有跨檔一致性或雜湊保證，須人工確認來源；它們不會自動輪替。
3. 建立全新隔離 DATA_DIR，複製包內 `stock1-db.json` 至選定的新 DB_PATH；其他 JSON sidecar 依原檔名放在新 DATA_DIR 根目錄。若包未包含可選 sidecar，不從其他包補入。DB_PATH 父目錄先建立；manifest 留在備份包供核對。
4. 使用新 DATA_DIR／DB_PATH、獨立測試埠（例如 `PORT=0`）及 `SCHEDULER=off` 啟動驗證，確認帳本、計畫、正式發布、pending／final 與基本面累積；券商連線需另還原密鑰／憑證檔，弱密鑰包則重新設定。
5. 驗證完成後先停止驗證服務，再切換正式設定並啟動。不要將檔案覆蓋到仍運作的服務目錄。需要回復時，同樣先停止新服務，再切回保留的原資料與設定。

工作排程器也必須安排在服務已停止的時段；程式填 `npm.cmd` 完整路徑，引數填 `run backup "D:\OneDrive\stock1-backup"`，起始位置填專案資料夾。不要把失敗重跑當成熱備份。有登記守門（`register-autostart.ps1`）的話，服務停掉後 10 分鐘內會被重新啟動：手動備份前先跑一次加 `-Stop` 的登記指令（停掉守門與伺服器），備份完再跑一次不加參數的登記指令。

## 個人交易計畫與可攜備份

個股明細的「建立我的計畫」可保存隔日沖或波段意圖；自選股頁的「我的交易計畫」可查看與修改。同一股票可有多個計畫。從卡片帶入時，只連結當時顯示且已保存的訊號；來源無法確認時明示為手動計畫。到價提醒仍可獨立使用，不會被當成停損。

首次草稿保留原始內容，首次啟用另凍結完整進場價、停損與股數。之後上移停損可高於原進場價，原風險基準不改寫。進場區間、風險預算及失效條件可另填；計畫價差風險不等於實際成交的 R 分母。結案或取消後不能重開。未送出的草稿僅留在目前頁面記憶體、按帳號隔離；輪詢、切頁或同頁重新登入可保留，重新整理或關閉頁面則不保留。

`GET /api/trade-plans` 回 `{ok,rev,schemaVersion:1,plans}`；`PUT /api/trade-plans` 帶相同 schema 與 rev。每人最多 1000 個計畫，每個計畫最多 100 次後續修改；不得省略既有計畫來刪除歷史。完整計畫與歷史另有 120 KiB 容量（UTF-8，含匯入標記預留），API 請求上限 128 KiB；這些上限同時適用，不代表最大長度內容都能一次送出。超限會明確拒絕，可由計畫視窗匯出保留全部個人資料；匯出不會自動騰出容量。

「更多 → 個人資料備份」匯出的 v2 格式包含計畫與修改歷史、checksum，不含密碼或其他帳號資料。v2 還原取代計畫，先預覽並建立完整還原點；舊 v1 備份缺少計畫，會保留目前計畫並在預覽說明。匯入時間與來源標示為未驗證，checksum 只檢查完整性，不證明事前決策。舊版程式會拒絕 v2 備份；產生新計畫後，回退程式前須先匯出資料並確認相容讀取，避免資料遺失。

## 部署到 Zeabur

本機與 LAN 模式之外，要在手機網路上也能看，可以把整個服務放到 Zeabur（或任何吃 Dockerfile 的平台）。前提與本機不同：站台在公網上，**開啟全站登入限制**（`REQUIRE_LOGIN=on`，僅保留健康檢查與登入流程所需的端點），資料放在掛載的持久磁碟，而且只能跑一個副本。

1. 在 Zeabur 建立服務並連到這個 GitHub repo，平台會直接用根目錄的 [Dockerfile](../Dockerfile)（Node 24、非 root、資料寫到 `/data`）。
2. 服務加一個 **Volume，掛載路徑 `/data`**。沒掛 volume 也能啟動，但資料在映像裡，重新部署就沒了。
3. 在服務的環境變數填入（先在本機 `npm run secret` 產生密鑰）：

   ```text
   NODE_ENV=production
   PUBLIC_ORIGIN=https://你的網域.zeabur.app
   COOKIE_SECURE=true
   REQUIRE_LOGIN=on
   TRUST_PROXY=on
   TRUST_PROXY_HOPS=1
   DATA_DIR=/data
   APP_SECRET=（npm run secret 產生的 32 字元以上隨機字串）
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=（至少 12 字元的強密碼）
   SCHEDULER=on
   ```

   `PORT` 由平台注入（Dockerfile 預設 8080），`HOST` 與 `TZ` 映像已設好。前面若再放 Cloudflare，`TRUST_PROXY` 改 `cloudflare`。
4. 部署完成後開網域，會直接看到登入畫面（未登入時連行情都不給，這是刻意的）。用 `ADMIN_USERNAME`／`ADMIN_PASSWORD` 登入，**立刻在「更多 → 帳號管理」改一次密碼**。如果 `/data` 放的是從本機搬來的資料庫，`ADMIN_USERNAME`／`ADMIN_PASSWORD` 不會生效，要用原本的帳號密碼登入；搬之前先在本機把預設密碼改掉，否則伺服器會拒絕啟動。
5. 在平台的 shell 或本機（把同一組環境變數放進 `.env`）跑 `npm run preflight`，它會列出哪些設定「不改就別上線」（✖）與「上線也行但要知道」（⚠）。

要點與限制：

- **只能單一副本。** 資料是單一 JSON 檔加程序內排程；同一台機器上的第二個程序會被 writer lease 擋下，跨機器的兩個副本則會互相覆蓋。
- **備援要自己拉回來。** 平台的 volume 不是異地備份：定期用「更多 → 帳號管理 → 整機匯出」（admin）把全站資料下載回本機，或用「更多 → 個人資料備份」匯出本人資料；詳見[整機備份與還原](#整機備份與還原)。
- **收盤後排程靠伺服器一直開著。** 主機停止時會中斷採集，重新啟動後最多補採前一個交易日。
- 券商 API（富邦）憑證用 `APP_SECRET` 加密後存在 `/data`：換掉 `APP_SECRET` 會讓已存的憑證讀不回來，要重新設定。
- 映像裡沒有 `.git`，更新方式是重新部署新的 commit。

## 環境變數與部署設定

本機設定集中在 [.env.example](../.env.example)，不要把實際 `.env` 提交至 GitHub。尚未建立 `.env` 時才複製範本；`npm start`、`start:lan`、`backup` 與 `start.bat` 會載入它。沒有此檔也能按本機預設啟動。

```text
NODE_ENV=development
HOST=127.0.0.1
PORT=5174
APP_SECRET=長且隨機之加密密鑰 (用於券商憑證與 API 設定加密，至少 32 字元)
ADMIN_USERNAME=admin
ADMIN_PASSWORD=強密碼 (至少 12 字元)
PUBLIC_ORIGIN=
COOKIE_SECURE=false
DATA_DIR=.data
UPDATE_CHECK=on   # 設 off 可關閉「跟 GitHub 比對版本」的對外查詢
ALLOWED_HOSTS=    # 額外允許的 Host 名稱（逗號分隔）；預設只認 127.0.0.1／localhost 與 LAN 模式列舉的本機位址，其餘回 421
TRUST_PROXY=off   # off｜on｜cloudflare：只有放在反向代理後面才設；on 取 x-forwarded-* 最右可信跳點，cloudflare 優先 cf-connecting-ip
TRUST_PROXY_HOPS=1 # 可信代理層數（on 模式取 x-forwarded-for 從右數第 N 段；代理是附加不是取代，最左段由客戶端自填）
SCHEDULER=on      # 收盤後排程（每 10 分鐘檢查、兩市場對齊後自動掃描與推進驗證）；設 off 回到「有人開 App 才算」
LOG_FILE=on       # 主控台訊息同步寫到 DATA_DIR/logs/server-YYYYMMDD.log（保留 14 天）；設 off 只留主控台
STOCK1_BACKUP_DIR= # 異地備份目標；也可直接傳給 npm run backup
REQUIRE_LOGIN=off # 對外部署才設 on：除健康探針與登入本身，所有 API 都要先登入，未登入連唯讀行情也不給
SESSION_MAX_AGE_MS= # 登入有效期（毫秒），預設 14 天
```

伺服器只回應 Host 在允許清單內的請求（其他一律 `421 Misdirected Request`）。這是為了擋 DNS rebinding：瀏覽器裡任何網頁都能把自己的網域指到 127.0.0.1 再打本機 API，Host 是唯一分得出「這是不是你自己開的網址」的線索。

範本預設為本機 HTTP，資料放在專案的 `.data`。**設定 production、綁非 loopback 位址或設定 `PUBLIC_ORIGIN` 時，`ADMIN_PASSWORD` 與 `APP_SECRET` 都必須達到強度要求，資料庫裡也不能還有帳號沒改掉預設密碼**，否則拒絕啟動。

若另行部署 HTTPS 服務，再依部署環境設定 `NODE_ENV=production`、`PUBLIC_ORIGIN`、`COOKIE_SECURE=true`、持久資料目錄與可信代理；不要把 HTTPS cookie 設定直接用在純 HTTP LAN。更換啟動方式前先完整停止舊程序，同一資料目錄只能有一個寫入程序。
