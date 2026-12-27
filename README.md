# Stock Cockpit｜盤勢雷達

[![CI](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml/badge.svg)](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml)
![Node.js 22/24](https://img.shields.io/badge/Node.js-22%20%7C%2024-339933?logo=nodedotjs&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**[開啟互動示範](https://kuotunyu.github.io/stock-cockpit/)** · [行情更新實驗室](https://kuotunyu.github.io/stock-cockpit/lab.html) · [看 30 秒操作影片](https://kuotunyu.github.io/stock-cockpit/#video)　免登入，使用合成資料。

這是我寫給自己和朋友的台股看盤工具，可以追蹤自選股、分析 K 線和記錄交易。收盤後，它會保存隔日沖與波段策略的選股清單，等後續交易日再檢驗結果。

**如果隔天才拿到更完整的資料，昨天選中的股票會跟著變嗎？** 系統保留第一次正式發布的名單和當時的計畫。後來的更正另存一版，成績單仍追蹤原本選出的股票。

[更正案例](#一次選股的兩份清單) · [離線重現](#離線重現) · [快速開始](#快速開始) · [工程設計](#工程設計)

![隔日沖桌面版，左側為功能導覽，中間是收盤後的三組訊號，右側為選定股票的盤中報價與日 K 線](docs/assets/overview.png)

*合成資料示範。中間是 9 月 4 日收盤後的選股依據，右側是 9 月 7 日的模擬報價。兩個時間點分開顯示。*

<details>
<summary>手機畫面 · 隔日沖總覽與技術分析</summary>

| 收盤後先看三組訊號 | 切到技術分析，查看日 K、成交量與 MACD |
|:---:|:---:|
| <img src="docs/assets/mobile-overview.png" width="300" alt="手機上的隔日沖總覽，訊號卡依序排列，下方有五個導覽分頁"> | <img src="docs/assets/mobile-chart.png" width="300" alt="手機技術分析頁的日 K、均線、成交量與 MACD 圖"> |

兩張圖都用同一組合成資料，在 Chromium 的 430 px 寬視窗擷取。

</details>

## 一次選股的兩份清單

假設同一天的波段策略跑了兩次。第二次多選了一檔，連第一檔的計畫價也變了。成績單該用哪一份？

試著[交換兩份清單的發布順序](https://kuotunyu.github.io/stock-cockpit/#replay)，對照每次送入的內容與最後留下的計畫。展示頁重播兩組預先算好的結果，[自動化測試](tests/backend/demo-replay.test.mjs)會用後端的發布函式逐步核對。

| 同一交易日、同一選股版本 | 收到的結果 | 系統如何處理 |
| --- | --- | --- |
| 首次完整掃描 | 2330，計畫進場價 100 元 | 正式發布，保存原始計畫與訊號 ID |
| 上游補齊資料後重算 | 2330 改為 200 元，新增 1101 | 另存更正，原始清單仍只有 2330，進場價仍是 100 元 |
| 再次送入第一份資料 | 2330，計畫進場價 100 元 | 沿用原發布紀錄，沒有多算一次 |

這是[可重跑的合成案例](tests/backend/verification-publication.test.mjs#L21-L33)。正式發布還要符合固定掃描範圍與資料品質條件。資料齊全但選出零檔，算一次成功採集。來源全數失敗時，系統會留下暫定結果，不能把那天算成零檔。

<details>
<summary>如果週五的清單到週一開盤前後才寫完，能用開盤價驗證嗎？</summary>

假設台北時間 08:59:59.999 開始寫入，09:00:00.001 才確認讀得到。這兩毫秒跨過開盤，無法證明開盤前已看得到清單。因此「次日開盤進場」的觀察維持 `pending`，原因是 `timing-uncertain`。如果 09:00 整或之後才開始寫入，這筆觀察會記為未進場（`late-publication`）。

[寫入時間測試](tests/backend/verification-publication.test.mjs#L52-L77) · [次開觀察判定](tests/backend/verification-population.test.mjs#L49-L62)

</details>

<details>
<summary>如果第 1 天就達標，為什麼第 5 天還不能算進波段成績？</summary>

如果只看已結案的訊號，先達標或先停損的股票會提早進入統計，還在觀察的股票則會被排除。波段成績單會等同一批訊號都滿 15 個官方交易日，才一起納入主比較。交易日曆不足以判斷時，成熟狀態保留為未知。

[未成熟案例](tests/backend/verification-review-template.test.mjs#L105-L116) · [五種觀察紀錄與完整輸出](docs/verification-review-template.md)

</details>

## 離線重現

下載或 clone 專案後，在根目錄用 Node.js 24 執行以下指令。這組測試直接呼叫後端的發布與統計函式，只用合成資料和臨時目錄，免裝 npm 套件，也不需要券商帳號。

```sh
node --test tests/backend/verification-policy.test.mjs
node --test tests/backend/demo-replay.test.mjs
node --test tests/backend/verification-publication.test.mjs
node --test tests/backend/verification-population.test.mjs
node --test tests/backend/verification-review-template.test.mjs
```

<details>
<summary>看完整的合成資料與計算結果</summary>

執行 `node tests/helpers/verification-review-fixtures.mjs` 會輸出五個獨立案例的 JSON。可以先找 `immature`，對照 `observedSessions` 為 5、`cohort.matureCount` 為 0。再看 `complete-zero`，採集完整但沒有報酬樣本，平均報酬保留為 `null`。

</details>

## 快速開始

### 1. 本機啟動

建議使用 **Node.js 24.15.0 以上的 24.x**，或 22.22.2 以上的 22.x。這兩個版本範圍可執行完整的開發測試。只執行 App 的最低版本見 [package.json](package.json)。

```sh
git clone https://github.com/kuotunyu/stock-cockpit.git
cd stock-cockpit
npm ci
npm start
```

開啟 <http://127.0.0.1:5174>。Windows 也可以雙擊 [start.bat](start.bat)。預設本機模式可直接瀏覽行情，登入後可保存自選股與交易帳本。新安裝的成績單需要累積交易日才有結果。

**第一次登入**請使用 `admin` / `admin1234`（空資料庫且未指定管理密碼時），到「更多 → 帳號管理」更換密碼。既有帳號的密碼不會因為修改 `.env` 自動重設。對外開放前請先閱讀第 3 或第 6 節。

<details>
<summary>Windows 啟動器、自動啟動與停止方式</summary>

Windows 也可以直接雙擊專案根目錄的 **`start.bat`**，把它「傳送到 → 桌面（建立捷徑）」就不用每次開終端機。啟動器先檢查 runtime Node 範圍（22.13 以上的 22.x 或 24+）、lock 與已安裝 runtime 套件。缺套件、檔案消失或 lock 更新時以 `npm ci` 修復；一般使用只安裝 runtime 套件，原本已有開發套件時則保留開發安裝。開發／測試的 jsdom Node 要求仍較高。

想讓它在登入 Windows 時自己開、掛了自己回來（伺服器沒開的交易日不會有收盤快照）：在 PowerShell 跑一次 `powershell -ExecutionPolicy Bypass -File scripts/register-autostart.ps1`。它登記工作排程「Stock1-server」：登入時以無視窗方式（`conhost --headless`）啟動 `scripts/stock1-watchdog.ps1` 常駐，每 10 分鐘看一次伺服器埠，沒在監聽就在背景重新啟動 `server.mjs`（當機會在 10 分鐘內拉回來），登記完也立刻啟動一次。伺服器與守門都沒有視窗，訊息都寫在 `DATA_DIR/logs/server-YYYYMMDD.log`（保留 14 天；`LOG_FILE=off` 可關）。暫停用 `-Stop`（下次登入自動恢復），移除自動啟動用 `-Unregister`。這是「登入才啟動」，電腦關機時仍不會採集。要更新程式：`git pull` 後在同一行指令後面加 `-Restart` 再跑一次，它會等伺服器手上的寫入落盤、停掉舊的，再用新程式啟動。

`start.bat` 透過 `scripts/start-local.mjs` 啟動真正的 `server.mjs`，載入 `.env`，等本次子程序的 IPC 與 `/api/health` 身份都確認 ready 才開瀏覽器，使用實際綁定埠（含自訂 `PORT`）。port 已被使用、初始化或安裝失敗會保留錯誤訊息，不會把另一個服務當成啟動成功。Ctrl+C 或關閉啟動器會停止子程序；正常關閉會排空寫入並釋放資料租約。強制終止或作業系統強制關窗仍不保證完成尚未落盤的工作。

</details>

<details>
<summary><strong>2. 更新到最新版</strong></summary>

```powershell
git pull --ff-only
npm install
```

更新程式前先停止原伺服器並等待完整結束，更新完成後再啟動；Node 不會熱載。只改前端時，瀏覽器 **Ctrl+F5** 即可。

「更多 → 資料來源 → 保存與正式採集狀態」可展開查詢行情讀取、資料保存、兩策略正式採集及歷史待補。保存旗標只反映本程序有沒有尚未恢復的已知失敗，查詢不會試寫磁碟。正式零訊號仍是成功發布；尚無採集證據的原因保持未知，背景補驗受阻不會撤銷已發布清單。待補按全部保存版本的份／筆／批分列，包含尚未到期的觀察；查詢本身不重新選股或啟動補驗。

後端在載入時記錄來源指紋和當時的 Git commit 與工作樹狀態。指紋涵蓋 `server.mjs`、`portfolio-risk.js`、`verification-evidence.mjs`、`verification-policy.mjs`、`stable-json.mjs`、`date-utils.mjs`、`cache-utils.mjs`、`package.json`、`package-lock.json`。只更新日期或發布規則也會提示重啟。

指紋不涵蓋環境設定、實際安裝的套件內容或 V8 bytecode。載入期間若同時修改檔案，各檔可能來自不同版本。工作樹有變更、無 Git 或 Git 狀態未知時，commit 無法精確代表全部來源。GitHub 比對以啟動時的 commit 為起點，磁碟或本分頁仍可能停在其他版本。

前端 `APP_SHELL_VERSION` 是載入 `app.js` 時固定的外殼發行宣告：伺服器送出 `app.js` 與 `sw.js` 時，把原始碼裡的佔位字串換成「所有外殼資產內容雜湊」（`stock1-shell-` 加 12 碼），任何一個外殼資產改了版本就換、Service Worker 快取名跟著換；維護 HTML／CSS／JS 不需要再手動遞增版號。啟動器的 runtime 安裝 stamp 同樣不是完整性認證：它比對 lock metadata、套件版本／入口與實際檔案清單及大小；不替代 npm tarball integrity 或安全稽核。

</details>

<details>
<summary><strong>3. 從手機／平板看盤（同一個 Wi-Fi）</strong></summary>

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

</details>

<details>
<summary><strong>4. 整機異地備份與停止服務後還原</strong></summary>

「更多 → 個人資料備份」匯出本人資料，適合帳號搬移；以下 CLI 是整機備份，包含所有帳號、帳本、計畫、正式發布 identity、pending／final 前向證據，以及基本面與處置歷史。每日 `.data/backups/` 與主檔在同一顆硬碟，只能防部分檔案損壞；異地包請放雲端同步資料夾、外接硬碟或 NAS。

先停止原 Stock1 服務，等程序完整結束，再以**相同工作目錄與 DATA_DIR／DB_PATH 設定**執行：

```powershell
npm run backup "D:\OneDrive\stock1-backup"
```

`npm run backup` 載入 `.env`；命令列目標優先於 `STOCK1_BACKUP_DIR`，不會自動記住。直接 `node scripts/backup.mjs` 時，DATA_DIR／DB_PATH 必須由環境提供（僅 APP_SECRET 保留讀 `.env` 的備援）。自訂 DB_PATH 必須在 canonical DATA_DIR 內且父目錄已存在；CLI 會顯示實際解析路徑。包內 `stock1-db.json` 永遠是該現役主檔，不能憑包內檔名推定原主檔路徑。

備份全程持有與 server 相同的 writer leases；服務仍在執行或備份中重啟服務會明確拒絕。這是**停止寫入後的一致備份**，不提供熱備份。每次先寫入唯一 `.stock1-backup-incomplete-*` 暫存目錄，JSON、長度、SHA-256 與 manifest 全部核對後，才 rename 發布 `stock1-backup-日期時間-UUID` 成功包。失敗不覆寫或輪替舊包；只輪替已驗證的新格式成功包，保留最新 30 份；與現役 canonical DATA_DIR 重疊的目錄永遠排除，不計入這 30 份。異常中断殘留的 incomplete 目錄不是成功包。

`manifest.json` 記錄格式版本、時間、stopped-writer 一致性、檔案清單與 hash、是否剝除券商憑證，不記錄密鑰或來源私密路徑。弱／未設定 APP_SECRET 時移除券商憑證；強密鑰時保留加密內容，**APP_SECRET 與券商憑證檔須另行安全保管**，不在此包內。風險 last-good 快取與同地 backups 不收錄；基本面歷史不可重建，必須保留。

放在雲端（Zeabur）時拿不到磁碟與 shell，改用 App 內的**整機匯出**：admin 登入後到「更多 → 帳號管理 → 整機匯出」下載一個 JSON（同樣三個檔、逐檔附長度與 sha256；它是最後一次落盤的內容，不是停機一致備份，回應會註明尚未落盤的寫入筆數）。拆回檔案（路徑用斜線或反斜線都可以）：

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

### 個人交易計畫與可攜備份

個股明細的「建立我的計畫」可保存隔日沖或波段意圖；自選股頁的「我的交易計畫」可查看與修改。同一股票可有多個計畫。從卡片帶入時，只連結當時顯示且已保存的訊號；來源無法確認時明示為手動計畫。到價提醒仍可獨立使用，不會被當成停損。

首次草稿保留原始內容，首次啟用另凍結完整進場價、停損與股數。之後上移停損可高於原進場價，原風險基準不改寫。進場區間、風險預算及失效條件可另填；計畫價差風險不等於實際成交的 R 分母。結案或取消後不能重開。未送出的草稿僅留在目前頁面記憶體、按帳號隔離；輪詢、切頁或同頁重新登入可保留，重新整理或關閉頁面則不保留。

`GET /api/trade-plans` 回 `{ok,rev,schemaVersion:1,plans}`；`PUT /api/trade-plans` 帶相同 schema 與 rev。每人最多 1000 個計畫，每個計畫最多 100 次後續修改；不得省略既有計畫來刪除歷史。完整計畫與歷史另有 120 KiB 容量（UTF-8，含匯入標記預留），API 請求上限 128 KiB；這些上限同時適用，不代表最大長度內容都能一次送出。超限會明確拒絕，可由計畫視窗匯出保留全部個人資料；匯出不會自動騰出容量。

「更多 → 個人資料備份」匯出的 v2 格式包含計畫與修改歷史、checksum，不含密碼或其他帳號資料。v2 還原取代計畫，先預覽並建立完整還原點；舊 v1 備份缺少計畫，會保留目前計畫並在預覽說明。匯入時間與來源標示為未驗證，checksum 只檢查完整性，不證明事前決策。舊版程式會拒絕 v2 備份；產生新計畫後，回退程式前須先匯出資料並確認相容讀取，避免資料遺失。

</details>

<details>
<summary><strong>5. 執行自動化測試</strong></summary>

```sh
npm run lint
npm test
npx playwright install chromium
npm run test:browser
```

`npm test` 在臨時目錄執行後端和前端 DOM 測試。瀏覽器套件另外檢查鍵盤操作、手機畫面、輪詢中的表單與離線重開。

要連線檢查官方來源和 Yahoo 的欄位，可另跑 `npm run test:live`。網路失敗會跳過該項，請查看跳過數。[CI](.github/workflows/ci.yml) 在主分支推送、標籤與 PR 時檢查離線套件，[Reliability](.github/workflows/reliability.yml) 每日另跑日期測試與上游檢查。詳細命令、隔離規則與覆蓋率限制見[測試指南](tests/README.md)。

</details>

<details>
<summary><strong>6. 部署到 Zeabur（對外使用）</strong></summary>

本機與 LAN 模式之外，要在手機網路上也能看，可以把整個服務放到 Zeabur（或任何吃 Dockerfile 的平台）。前提與本機不同：站台在公網上，**開啟全站登入限制**（`REQUIRE_LOGIN=on`，僅保留健康檢查與登入流程所需的端點），資料放在掛載的持久磁碟，而且只能跑一個副本。

1. 在 Zeabur 建立服務並連到這個 GitHub repo，平台會直接用根目錄的 [Dockerfile](Dockerfile)（Node 24、非 root、資料寫到 `/data`）。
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
- **備援要自己拉回來。** 平台的 volume 不是異地備份：定期用「更多 → 帳號管理 → 整機匯出」（admin）把全站資料下載回本機，或用「更多 → 個人資料備份」匯出本人資料；拆檔與還原見第 4 節。
- **收盤後排程靠伺服器一直開著。** 主機停止時會中斷採集，重新啟動後最多補採前一個交易日。
- 券商 API（富邦）憑證用 `APP_SECRET` 加密後存在 `/data`：換掉 `APP_SECRET` 會讓已存的憑證讀不回來，要重新設定。
- 映像裡沒有 `.git`，更新方式是重新部署新的 commit。

</details>

## 工程設計

這套工具給少數人共用，後端用 Node.js 原生 HTTP，前端用原生 JavaScript 和 Canvas。部署只需一個寫入程序。代價是每次修改都要複製並保存整份 JSON，資料累積後，寫入成本也會增加。

[只改一檔自選股，要等多久？](docs/performance.md) 用 20 個完成日的合成資料實測，背景同時寫入時，無損壓縮已完成的驗證證據讓儲存 p95 從 **2,124.0 ms 降到 107.4 ms**。報告附逐筆樣本和重現指令。

[1,000 檔一起改價，慢在更新數字還是搬動整列？](docs/quote-bulk.md) 桌機 Chromium 合成測試中，排名固定時從更新到第二次畫面回呼的 p95 從 **339.2 ms 降到 193.7 ms**。九組行情輪換時縮短 30.7%，八組排名完全反轉時沒有穩定改善。報告附 1,700 筆樣本與重現指令。

[在自己的瀏覽器試試看](https://kuotunyu.github.io/stock-cockpit/lab.html)。把 1,000 檔從「排名輪換」切到「排名反轉」，需要搬動的列會從 111 增加到 875。點選曲線可以追蹤單一股票，也能實測兩種更新方法。桌機報告顯示完整選股頁各 50 次的 p95，本機實測顯示精簡清單各 3 次的中位數，兩組耗時請分開看。

前三輪實驗記錄了[延後整列繪製的列高問題](docs/quote-render.md)、[保留畫面外走勢圖的取捨](docs/quote-optimization.md)，以及[只改一檔時如何沿用其餘 999 列](docs/quote-updates.md)。

| 可能發生的狀況 | 如何處理 | 可重現的測試 |
| --- | --- | --- |
| 帳本已存好，但瀏覽器斷線 | 先讀回核對。重送同一筆舊版本會收到 `409`，避免重複記帳 | [遺失回應](tests/backend/write-confirmation.test.mjs) |
| 清空手續費時斷線，另一分頁剛好新增交易 | 除了版本號，還要核對原交易的費用來源已改回估算。手填 0 元仍是有效金額 | [跨分頁編輯](tests/frontend/write-outcome.test.mjs) |
| 寫檔途中失敗 | 寫入佇列丟棄草稿，讀者只看得到上一個成功版本 | [寫入失敗與復原](tests/backend/api-persistence-rollback.test.mjs) |
| PWA 更新到一半斷線 | 保留可用的舊版介面。行情 API 不從離線快取讀取 | [Chromium 離線重開](tests/browser/pwa-lifecycle.test.mjs) |

[系統架構與交易時序](docs/architecture.md) · [選股與帳本規則](docs/architecture.md#策略驗證與選股引擎) · [驗證模型與證據保存](docs/verification.md)

<details>
<summary>API 規格與登入權限</summary>

預設本機模式可免登入查看公開行情、訊號與技術分析。讀取個人資料或修改個人與共享資料都需要登入。啟用 `REQUIRE_LOGIN=on` 時，只有下表特別標示的端點仍可免登入。

| 模組分類 | 主要 API 端點 | 功能說明 |
|---|---|---|
| **服務健康** | `GET /api/health`、`GET /api/app-version`、`GET /api/sources`、`GET /api/operational-status` | 啟動就緒／待寫入、版本比對、行情來源，以及只讀保存／正式採集／待補摘要 |
| **身分驗證** | `/api/auth/*`、`/api/admin/users` | 管理者帳號登入、Session 管理與權限控制 |
| **行情與大盤** | `/api/symbols`、`/api/quotes`、`/api/markets`、`/api/market-session`、`/api/market/breadth` | 搜尋、報價、市場時段、大盤位階、漲跌家數與事件；期指日盤顯示基差，夜盤另標與現貨收盤之差 |
| **個股資料** | `/api/institutional`、`/api/margin`、`/api/company`、`/api/fundamentals`、`/api/technical-analysis` | 法人、融資融券、公司概況、基本面與 K 線分析 |
| **選股引擎** | `/api/overnight*`、`/api/swing*` | 隔日沖、波段選股訊號與每日歷史前向驗證成績單 |
| **注意處置** | `/api/surveillance-board` | 官方注意股票、處置股票與全額交割即時看板 |
| **個人資料** | `/api/watchlists`、`/api/alerts`、`/api/trades`、`/api/trade-plans`、`/api/personal-data/*` | 自選股、到價提醒、交易帳本、個人交易計畫、個人備份匯出與預覽／確認復原 |
| **券商與備註** | `/api/broker/settings`、`/api/broker/test`、`/api/notes`、`/api/notes/recent` | 登入後管理券商行情設定或新增共享備註；近期共享備註可公開讀取 |

完整端點清單由 `node scripts/api-routes.mjs --write` 從 `server.mjs` 的路由表產生（`tests/backend/api-routes.test.mjs` 釘住不漂移）；方法欄以外的請求一律 405，「需登入」未登入回 401，「需管理者」非管理者回 403：

<!-- api-routes:start -->
| 方法 | 路徑 | 登入 |
|---|---|---|
| `GET` | `/api/admin/machine-export` | 需管理者 |
| `GET`、`POST`、`PATCH`、`DELETE` | `/api/admin/users` | 需管理者 |
| `GET`、`PUT` | `/api/alerts` | 需登入 |
| `GET` | `/api/app-version` | 免登入 |
| `POST` | `/api/auth/login` | 免登入（`REQUIRE_LOGIN=on` 也開放） |
| `POST` | `/api/auth/logout` | 免登入（`REQUIRE_LOGIN=on` 也開放） |
| `GET` | `/api/auth/me` | 免登入（`REQUIRE_LOGIN=on` 也開放） |
| `POST` | `/api/auth/password` | 需登入 |
| `GET` | `/api/backtest/overnight` | 免登入 |
| `GET`、`POST`、`DELETE` | `/api/broker/settings` | 需登入 |
| `POST` | `/api/broker/test` | 需登入 |
| `GET`、`PUT`、`POST` | `/api/company` | 讀取免登入；修改需登入 |
| `GET` | `/api/fundamentals` | 免登入 |
| `GET` | `/api/health` | 免登入（`REQUIRE_LOGIN=on` 也開放） |
| `GET` | `/api/institutional` | 免登入 |
| `GET` | `/api/instrument-profile` | 免登入 |
| `GET` | `/api/margin` | 免登入 |
| `GET` | `/api/market-session` | 免登入 |
| `GET` | `/api/market/breadth` | 免登入 |
| `GET` | `/api/markets` | 免登入；登入後帶個人狀態 |
| `GET`、`POST`、`DELETE` | `/api/notes` | 讀取免登入；新增、刪除需登入 |
| `GET` | `/api/notes/recent` | 免登入；登入後帶個人狀態 |
| `GET` | `/api/operational-status` | 免登入 |
| `GET` | `/api/overnight` | 免登入 |
| `GET` | `/api/overnight/verify` | 免登入 |
| `GET` | `/api/overnight/verify/history` | 免登入 |
| `GET` | `/api/personal-data/export` | 需登入 |
| `POST` | `/api/personal-data/restore` | 需登入 |
| `POST` | `/api/personal-data/restore/preview` | 需登入 |
| `GET` | `/api/quotes` | 免登入；登入後帶個人狀態 |
| `GET` | `/api/sources` | 免登入；登入後帶個人狀態 |
| `GET` | `/api/surveillance-board` | 免登入 |
| `GET` | `/api/swing` | 免登入；登入後帶個人狀態 |
| `GET` | `/api/swing/inspect` | 免登入 |
| `GET` | `/api/swing/verify` | 免登入 |
| `GET` | `/api/symbols` | 免登入 |
| `GET` | `/api/technical-analysis` | 免登入 |
| `GET`、`PUT` | `/api/trade-plans` | 需登入 |
| `GET`、`PUT` | `/api/trades` | 需登入 |
| `GET`、`PUT` | `/api/watchlists` | 需登入 |
<!-- api-routes:end -->

</details>

<details>
<summary>環境變數與部署設定</summary>

本機設定集中在 [.env.example](.env.example)，不要把實際 `.env` 提交至 GitHub。尚未建立 `.env` 時才複製範本；`npm start`、`start:lan`、`backup` 與 `start.bat` 會載入它。沒有此檔也能按本機預設啟動。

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

</details>

> 僅供個人研究和觀察，不提供下單功能。訊號與假設損益不代表實際成交或投資建議，實際費稅請以券商對帳單為準。
