# Stock Cockpit｜盤勢雷達

[![CI](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml/badge.svg)](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml)
![Node.js 22/24](https://img.shields.io/badge/Node.js-22%20%7C%2024-339933?logo=nodedotjs&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

我為自己和朋友寫了這套台股看盤工具。盤中看自選股和 K 線、記錄交易，收盤後保存選股清單，用後續行情驗證。

**[30 秒操作影片](https://kuotunyu.github.io/stock-cockpit/#video)** · [選股發布重播](https://kuotunyu.github.io/stock-cockpit/) · [行情更新實驗室](https://kuotunyu.github.io/stock-cockpit/lab.html)

展示免登入，畫面與效能實驗都用合成資料。要看實際行情，請先[在本機啟動](#快速開始)。

- **[資料更正](#一次選股的兩份清單)**　重算後多選了一檔，該算進成績嗎？系統另存更正，成績單仍追蹤首次正式發布的清單。
- **[前端渲染](#一千檔同時改價)**　1,000 檔同時改價、排名固定時，更新 p95 從 **339.2 降到 193.7 ms**。排名反轉時沒有穩定改善。
- **[後端儲存](#只改一檔自選股)**　在背景同時寫入的測試中，無損壓縮驗證證據讓自選股儲存 p95 從 **2,124.0 降到 107.4 ms**。

![隔日沖桌面版，左側為功能導覽，中間是收盤後的三組訊號，右側為選定股票的盤中報價與日 K 線](docs/assets/overview.png)

*合成資料示範。中間是 9 月 4 日收盤後的選股依據，右側是 9 月 7 日的模擬報價。兩個時間點分開顯示。*

<details>
<summary>手機畫面 · 隔日沖總覽與技術分析</summary>

| 收盤後先看三組訊號 | 切到技術分析，查看日 K、成交量與 MACD |
|:---:|:---:|
| <img src="docs/assets/mobile-overview.png" width="300" alt="手機上的隔日沖總覽，訊號卡依序排列，下方有五個導覽分頁"> | <img src="docs/assets/mobile-chart.png" width="300" alt="手機技術分析頁的日 K、均線、成交量與 MACD 圖"> |

兩張圖都用同一組合成資料，在 Chromium 的 430 px 寬視窗擷取。

</details>

[行情時效](#行情時效) · [工程設計](#工程設計) · [離線重現](#離線重現) · [架構與時序圖](docs/architecture.md) · [使用與維護](docs/operations.md)

在本機版「技術分析」選一檔自選股，用滑鼠、左右鍵或手機橫滑逐根看開高低收、成交量和 MACD。按「最新」回到最後一根，按「設提醒」可開啟同檔股票的到價表單。

## 行情時效

選「官方資料」時，盤中前景分頁約每 10 秒查一次已追蹤的股票。上方時間代表這批資料何時產生。**想知道某一檔的報價時間，請看個股明細。** [盤中實測與更新限制](docs/quote-latency.md)說明為什麼查詢成功仍可能沒有新成交。

選「券商資料」時，登入並在「更多 → 富邦 API」完成個人設定，取得券商快照後，在個股明細按 **開啟串流**。前景可監看一檔富邦逐筆成交和到價提醒，切到背景或更換個股會停止。下方快照與行情列表仍需手動更新。[訂閱方式、重連與限制](docs/quote-latency.md#富邦逐筆成交)

盤中選股和自選股用短暫紅框或綠框標出相較上一輪上漲或下跌的價格。「更多 → 提醒中心」可以查看等待中、接近目標與已觸發的提醒，並試聽音效和測試已授權的桌面通知。

點頂欄的行情時間，打開「行情連線與延遲」。面板分開顯示查詢耗時、上次收到回應的時間，以及盤中個股報價距今多久。

提醒有兩種判斷方式。假設目標價是 100 元，第一筆有效報價已是 101 元，「漲到」會觸發，「向上穿越」則要先觀察到低於 100 元的價格，再看到 100 元以上的報價。向下穿越方向相反。到「更多 → 提醒中心」可查觸發價格、來源與時間，並重新啟用。每條提醒保留最近 10 次紀錄，輪詢間的短暫穿越可能無法捕捉。

本輪缺價時，畫面保留前次價格和原報價時間，並標示「缺價」。盤中超過兩分鐘的個股報價會標示為「舊報價」。若只收到 MIS 參考價、Yahoo 備援或收盤價，提醒會等到下一筆有效成交報價。到價判斷還要求報價在當日、未早於提醒建立時間且距今兩分鐘內。[查看來源、快取與提醒限制](docs/architecture.md#盤中報價的時間)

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

## 工程設計

前端用原生 JavaScript 和 Canvas 繪圖，支援桌機與手機，可安裝為 PWA。後端用 Node.js 原生 HTTP，少數帳號共用一台主機，資料由單一程序寫入 JSON。

### 一千檔同時改價

[開啟行情更新實驗室](https://kuotunyu.github.io/stock-cockpit/lab.html)，選「排名輪換」。每一檔的名次都變了，但只要把領先的一組移到最後，另外 889 列就不必搬動。程式用[最長遞增子序列](app.js#L9019)找出能保留相對順序的列，再原地更新價量與走勢圖。

<a href="https://kuotunyu.github.io/stock-cockpit/lab.html">
  <picture>
    <source media="(max-width: 580px)" srcset="docs/assets/quote-lab-mobile.png">
    <img src="docs/assets/quote-lab.png" alt="1,000 檔輪換只需搬動 111 列。桌機報告 p95 從 306.1 降到 212.0 毫秒。點圖開啟實驗室。">
  </picture>
</a>

切到「排名反轉」，需要搬動的列增至 **875**。即使 JavaScript 更早完成，等到第二次畫面回呼的時間也沒有穩定縮短。

桌機報告在 Chromium 跑完整選股頁，每組 50 次，p95 取由快到慢第 48 筆。實驗室的「在此裝置實測」用精簡清單，各量 3 次取中位數。兩者都不含網路延遲，無法用來推算行情有多新。

[更新演算法與反轉複測](docs/quote-bulk.md) · [1,700 筆原始樣本](docs/benchmarks/quote-bulk-18d30aa.json) · [逐列驗證](tests/frontend/quote-bulk.test.mjs)

<details>
<summary>從初次渲染到增量更新的三輪實驗</summary>

前三輪實驗記錄了[延後整列繪製的列高問題](docs/quote-render.md)、[保留畫面外走勢圖的取捨](docs/quote-optimization.md)，以及[只改一檔時如何沿用其餘 999 列](docs/quote-updates.md)。

</details>

### 只改一檔自選股

自選股與選股證據共用主檔。每次儲存都得等前面的寫入完成，再複製、序列化並寫回整份資料。幾週前的驗證紀錄也會影響今天的等待時間。

用相同程式和 20 個完成日的合成資料，比較兩種保存格式。把已完成的證據無損壓縮後，主檔從 **95.35 縮到 4.64 MiB**。有背景寫入時，自選股儲存 p95 從 2,124.0 降到 107.4 ms。資料刻意重複，計時不含首次壓縮，實際效果取決於資料內容與硬體。

[儲存實驗與原始樣本](docs/performance.md) · [寫入耗時分解](docs/save-cost.md) · [證據壓縮實作](verification-evidence.mjs)

### 寫入失敗或連線中斷

| 可能發生的狀況 | 如何處理 | 可重現的測試 |
| --- | --- | --- |
| 帳本已存好，但瀏覽器斷線 | 先讀回核對。重送同一筆舊版本會收到 `409`，避免重複記帳 | [遺失回應](tests/backend/write-confirmation.test.mjs) |
| 清空手續費時斷線，另一分頁剛好新增交易 | 除了版本號，還要核對原交易的費用來源已改回估算。手填 0 元仍是有效金額 | [跨分頁編輯](tests/frontend/write-outcome.test.mjs) |
| 寫檔途中失敗 | 寫入佇列丟棄草稿，讀者只看得到上一個成功版本 | [寫入失敗與復原](tests/backend/api-persistence-rollback.test.mjs) |
| PWA 更新到一半斷線 | 保留可用的舊版介面。行情 API 不從離線快取讀取 | [Chromium 離線重開](tests/browser/pwa-lifecycle.test.mjs) |

[系統架構與交易時序](docs/architecture.md) · [選股與帳本規則](docs/architecture.md#策略驗證與選股引擎) · [驗證模型與證據保存](docs/verification.md)

## 離線重現

下載或 clone 專案後，用 Node.js 24 在根目錄執行。以下測試用臨時目錄、合成資料和已提交的樣本，免裝 npm 套件，也不需要券商帳號。

```sh
# 交換發布順序，逐步比對展示與後端的處理結果
node --test tests/backend/demo-replay.test.mjs

# 模擬寫入失敗，確認下一筆成功寫入不會帶入失敗的草稿
node --test tests/backend/api-persistence-rollback.test.mjs

# 由既有樣本重算報告與實驗室的數字
node --test tests/backend/verification-report.test.mjs tests/backend/quote-bulk-profile.test.mjs tests/backend/lab-results.test.mjs
```

<details>
<summary>驗證發布條件、樣本成熟時間與五組合成案例</summary>

```sh
node --test tests/backend/verification-policy.test.mjs
node --test tests/backend/verification-publication.test.mjs
node --test tests/backend/verification-population.test.mjs
node --test tests/backend/verification-review-template.test.mjs
```

執行 `node tests/helpers/verification-review-fixtures.mjs` 會輸出五個獨立案例的 JSON。可以先找 `immature`，對照 `observedSessions` 為 5、`cohort.matureCount` 為 0。再看 `complete-zero`，採集完整但沒有報酬樣本，平均報酬保留為 `null`。

</details>

## 快速開始

建議使用 **Node.js 24.15.0 以上的 24.x**，或 22.22.2 以上的 22.x。這兩個版本範圍可執行完整的開發測試。只執行 App 的最低版本見 [package.json](package.json)。

```sh
git clone https://github.com/kuotunyu/stock-cockpit.git
cd stock-cockpit
npm ci
npm start
```

開啟 <http://127.0.0.1:5174>。Windows 也可以雙擊 [start.bat](start.bat)。預設本機模式可直接瀏覽行情，登入後可保存自選股與交易帳本。新安裝的成績單需要累積交易日才有結果。

**第一次登入**請使用 `admin` / `admin1234`（空資料庫且未指定管理密碼時），到「更多 → 帳號管理」更換密碼。既有帳號的密碼不會因為修改 `.env` 自動重設。要讓其他裝置連線，請先閱讀[區域網路設定](docs/operations.md#區域網路看盤)或[對外部署](docs/operations.md#部署到-zeabur)。

[Windows 啟動與停止](docs/operations.md#windows-啟動與停止) · [更新版本](docs/operations.md#更新到最新版) · [備份與還原](docs/operations.md#整機備份與還原) · [環境變數](docs/operations.md#環境變數與部署設定)

<details>
<summary>執行完整自動化測試</summary>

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
<summary>API 規格與登入權限</summary>

預設本機模式可免登入查看公開行情、訊號與技術分析。讀取個人資料或修改個人與共享資料都需要登入。啟用 `REQUIRE_LOGIN=on` 時，只有下表特別標示的端點仍可免登入。

| 模組分類 | 主要 API 端點 | 功能說明 |
|---|---|---|
| **服務健康** | `GET /api/health`、`GET /api/app-version`、`GET /api/sources`、`GET /api/operational-status` | 啟動就緒／待寫入、版本比對、行情來源，以及只讀保存／正式採集／待補摘要 |
| **身分驗證** | `/api/auth/*`、`/api/admin/users` | 管理者帳號登入、Session 管理與權限控制 |
| **行情與大盤** | `/api/symbols`、`/api/quotes`、`/api/markets`、`/api/market-session`、`/api/market/breadth` | 搜尋、報價、市場時段、大盤位階、漲跌家數與事件；期指日盤顯示基差，夜盤另標與現貨收盤之差 |
| **個股資料** | `/api/institutional`、`/api/margin`、`/api/company`、`/api/fundamentals`、`/api/technical-analysis` | 法人、融資融券、公司概況、基本面與 K 線分析 |
| **選股引擎** | `/api/overnight*`、`/api/swing*` | 隔日沖、波段選股訊號與每日歷史前向驗證成績單 |
| **注意處置** | `/api/surveillance-board` | 官方注意股票、處置股票與全額交割看板 |
| **個人資料** | `/api/watchlists`、`/api/alerts`、`/api/trades`、`/api/trade-plans`、`/api/personal-data/*` | 自選股、到價提醒、交易帳本、個人交易計畫、個人備份匯出與預覽／確認復原 |
| **券商與備註** | `/api/broker/settings`、`/api/broker/test`、`/api/broker/stream`、`/api/notes`、`/api/notes/recent` | 登入後管理券商行情設定或新增共享備註；近期共享備註可公開讀取 |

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
| `GET` | `/api/broker/stream` | 需登入 |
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

> 僅供個人研究和觀察，不提供下單功能。訊號與假設損益不代表實際成交或投資建議，實際費稅請以券商對帳單為準。
