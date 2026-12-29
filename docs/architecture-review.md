# 十五階段後的架構複審

[架構導覽](architecture.md) · [模組邊界決策](adr/0005-boundaries.md) · [驗收紀錄](https://github.com/kuotunyu/stock-cockpit/actions/runs/52439884480)

**下一輪先改善盤中行情。** 一台主機供少數人使用，保留目前的單程序、單一寫入者與原生前端。先處理批次之間互相等待、維護頁誤報寫入數兩個可重現的問題，再依量測決定是否搬移資料。本文以 [6e7fc2f](https://github.com/kuotunyu/stock-cockpit/commit/6e7fc2f8d7638bfe7a72750bd5d05bbf3e544e44) 為基準，未變更報價、選股、提醒或記帳規則。

## 01　最先影響看盤的等待

> 此處記錄第十五階段的問題。第十七階段的[實作與量測](quote-incremental.md)已驗證末批失敗時保留首檔價格與提醒。

選取 2330，另外追蹤 100 檔。第一個請求包含 2330 並標上優先查詢，第二個請求只有最後一檔。離線實驗固定第一批成功，控制第二批何時回來。

```mermaid
sequenceDiagram
  participant U as 看盤頁
  participant A as 首批 100 檔
  participant B as 第 101 檔
  U->>A: 優先查詢 2330
  U->>B: 查詢剩餘股票
  A-->>U: 已收到第一批
  Note over U: 尚未套用 2330，也未檢查提醒
  alt 第二批成功
    B-->>U: 收到剩餘資料
    U->>U: 整輪合併，檢查一次提醒
  else 第二批失敗
    B-->>U: 請求失敗
    U->>U: 整輪報錯，保留舊畫面
  end
```

| 第二批狀態 | 2330 送進合併函式 | 提醒檢查次數 | 載入函式回傳 |
|---|---|---:|---|
| 等待中 | 否 | 0 | 未完成 |
| 成功 | 是 | 1 | `true` |
| 拋出錯誤 | 否 | 0 | `true` |

[重現程式](../scripts/quote-batch-probe.mjs) 在 jsdom 執行原版 `loadMarketData`，以合成回應取代網路，以計數器取代合併和提醒函式。表中量到的是呼叫順序，無法據此推算實際漏報率或延遲毫秒數。百檔內沒有這個跨請求案例，仍可能等同批的備援查詢。

[前端](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/app.js#L6628-L6746) 先排序、每百檔切批，再用 `Promise.all` 等整輪。失敗與成功都回傳 `true`，讓[輪詢端](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/app.js#L15147-L15174) 的 `quoteApplied` 無法區分兩種結果，失敗時仍可能啟動有節流的法人與融資券刷新。錯誤本身有顯示。後端還有 [MIS 共用佇列](../mis-feed.mjs#L193) 和[備援查詢](../quote-providers.mjs#L86-L178)，提高輪詢頻率無法消除這些等待。第二十一階段新增[前景備援的等待上限與公開來源實測](quote-latency.md#公開行情取樣)。

**建議先量再改。** 第一個變更只加本機量測，記錄送出、收到各批、驗證並套用、提醒判定與下一次繪製的時間。請求耗時用同一台裝置的單調時鐘。交易所時間與校正後的報價年齡另列，缺價與備援分開統計。保留原始樣本順序、成功筆數與失敗分母，不記帳號、憑證或個人清單。

第二個變更再把每輪結果分成完整、部分、失敗與作廢。成功批次可先更新明細，整輪結束才更新覆蓋率。每檔保留來源、觀察時間與輪次。失敗批次揭露缺口，不能把舊值標成新成交。若先僅更新顯示，必須明示提醒尚未判定。

驗收用 1、25、100、101、300 檔，交錯延遲、失敗、切換帳號或來源、移除自選及舊請求晚回。要求慢批次不阻塞首批、同一成交最多提醒一次、斷線後穿越重新取樣、失敗不得算成完整。比較首檔可見與整輪完成的 p50、p95，並核對上游請求數和限流次數。保留[行情判定核心](../quote-alert-core.js)和[列表渲染器](../quote-renderer.js)，只抽取負責請求及提交的協調邏輯。

## 02　背景工作與保存狀態

> 下文記錄第十五階段的問題。第十九階段已[分開顯示背景工作與主檔保存](operations.md#背景工作與主檔保存)。[排空與匯出測試](../tests/backend/api-admin-machine-export.test.mjs)涵蓋純查詢、關機時衍生寫入與未提交草稿，[故障測試](../tests/backend/operational-status.test.mjs)檢查修復前後的成功時間。

[背景工作管理](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/background-tasks.mjs#L13-L17) 將持久化佇列、一般背景工作與股利寫入加總。[關機](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/server.mjs#L6042-L6064) 需要等待這些工作，但備份與[維護 API](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/server.mjs#L4866-L4879) 都沿用 `pendingWrites`。畫面會說有幾筆等待保存，備份還會提示稍後再下載。

離線對照中，持久化與股利佇列都為零，僅追蹤一個尚未結束、沒有寫入的 Promise，計數由 0 變 1，完成排空後回到 0。[收盤計時器](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/close-scheduler.mjs) 也會在等待資料來源時追蹤整輪。這項觀察不表示已遺失資料。

**低成本修正**是先把提示改為「尚有背景工作」，再區分可能新增寫入的工作、實際寫入佇列與最後失敗。保留既有欄位相容性，禁止靠縮小關機等待集合來修正文案。驗收涵蓋純讀取、寫入中、排空期間新增寫入、真正寫入失敗，以及[備份輸出](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/server.mjs#L803)與[維護頁](https://github.com/kuotunyu/stock-cockpit/blob/6e7fc2f/app.js#L6170)一致性。

## 03　模組化成果與成本

| 指標 | [重構前](https://github.com/kuotunyu/stock-cockpit/tree/67b47ea) | 第十五階段 |
|---|---:|---:|
| server.mjs 行數 | 17,398 | 6,596 |
| app.js 行數 | 16,412 | 16,192 |
| 後端入口直接匯入的本地檔案 | 7 | 52 |
| 從入口可達的本地檔案，含入口 | 8 | 56 |
| 可達檔案總行數 | 18,044 | 19,403 |
| 本地靜態匯入關係 | 10 | 217 |
| 偵測到的循環／來源指紋漏列 | 0／0 | 0／0 |

後端入口縮短約 62%，可達程式總量增長約 7.5%。目前沒有發現靜態循環，但入口仍直接組裝大多數模組。前端入口只縮短約 1.3%。應優先隔離會同時影響查價、畫面與提醒的狀態，保留已集中處理方法與權限的 [API 派發器](../server.mjs#L4853-L4867)。

[統計程式](../scripts/architecture-snapshot.mjs) 讀取兩個 Git 版本，由 Node 解析相對路徑的靜態匯入，包含副作用匯入的共用風險模組。行數包含註解與內部空行，排除尾端空白。動態載入、函式注入、全域物件及前端 script 載入次序不在圖內。指紋檢查比對各版本 `sourceFiles` 的字串清單，無法驗證執行期注入的依賴。

下次加模組時要同時維護[服務版本](../server.mjs#L1520)、[ESLint](../eslint.config.mjs)、[重啟判定測試](../tests/backend/runtime-version.test.mjs)與[Windows 啟動測試](../tests/backend/windows-launcher.test.mjs)。建議在 CI 另由入口推導檔案集合，刻意漏列一個間接匯入時必須失敗。測試若只照抄正式清單，兩邊可能一起漏掉同一檔。

## 04　其餘系統的決策

| 範圍 | 現有保障與證據 | 下一個決策條件 |
|---|---|---|
| 券商與資料來源 | [券商連線](../broker-feed.mjs) 檢查工作階段，單檔逐筆與手動快照分開。既有 [MIS 六次取樣](quote-latency.md) 未取得有效成交價 | 先以授權帳號驗收單檔成交、靜默、重連與登出，量到事件及接收時間後再考慮多檔。模擬 SDK 與 Pages 不足以驗收實盤 |
| 選股、日曆與驗證 | [正式發布](verification.md)、[兩市收盤對齊](../close-policy.mjs)、[候選池續跑](../verification-jobs.mjs) 各有獨立判斷 | 保留發布版本與時間界線。若再拆策略組裝，先回放相同輸入，比對候選集合、首次發布與成熟分母 |
| 個人資料、交易、復原 | [持久化](../persistence.mjs) 仍複製與序列化整庫。[既有 20 日實驗](save-cost.md) 壓縮證據加縮排時，並發保存 p95 為 201.1 ms，未壓縮時為 3,865 ms | 以 20、120、250 日重測並分開排隊和寫盤時間。若壓縮後仍持續阻塞自選保存，再評估分離驗證證據，先驗整庫備份與中斷復原 |
| 身分與權限 | [路由授權](../access-policy.mjs) 與[登入工作階段](../auth-sessions.mjs)分離，另有個人備份及券商連線 | 增量刷新必須綁定當前帳號，登出後延遲回應不可寫回。維持單一寫入者，不為少數使用者增加跨服務認證 |
| UI、PWA 與作品集 | 原版 UI、[合成重播](../replay/)與[效能實驗](performance.md)能分別驗證操作、故障情境及渲染 | 把 101 檔實驗做成可控制延遲的對照展示，明示合成資料。離線外殼與快取資料不能標成新行情 |
| 發布與回歸 | [本次 CI](https://github.com/kuotunyu/stock-cockpit/actions/runs/52439884480) 六項通過。本機完整瀏覽器 75 項，另測 WebKit 3 項，部署後雙引擎 12 項 | 本次 Chromium 用時 13 分 7 秒，若反覆接近 15 分鐘上限，再依檔案分組。保留各組失敗畫面、測試總數與跳過數 |

## 重現方式

完整 Git 歷史、Node.js 24 與已安裝的開發依賴即可。第一個指令固定比較兩版，需 Node 的實驗性 VM 模組旗標。第二個指令執行工作樹的前端，日後修復後應觀察到不同結果。

```sh
node --experimental-vm-modules scripts/architecture-snapshot.mjs
node scripts/quote-batch-probe.mjs
node --test tests/backend/background-scheduler.test.mjs tests/frontend/data-status-failure.test.mjs
```

此次為程式碼、依賴與離線行為複審。沒有使用個人帳本、登入真實券商或量測本次盤中行情。手機採模擬視窗與觸控測試，未使用實體手機。
