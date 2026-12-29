# 系統架構與設計取捨

[回到首頁](../README.md) · [十五階段架構複審](architecture-review.md) · [架構決策紀錄](adr/README.md) · [行情時效](#盤中報價的時間) · [選股與驗證](#策略驗證與選股引擎) · [交易帳本](#交易帳本-v2-稅則與損益試算) · [測試指南](../tests/README.md)

這個工具的使用規模是一台主機、少數帳號。前端用原生 JavaScript、Canvas 和 PWA，後端用 Node.js 原生 HTTP，行情來自 TWSE、TPEx、期交所等來源。兩個直接執行期相依套件是富邦行情 SDK 和供它使用的 [query-string 相容套件](../compat/query-string)。

## 從一筆訊號追到驗證結果

| 要回答的問題 | 程式入口 | 可核對的證據 |
| --- | --- | --- |
| 哪次掃描符合正式發布條件？ | [`verification-policy.mjs`](../verification-policy.mjs) 判斷選股版本、掃描範圍與資料完整性 | [不載入伺服器的規則測試](../tests/backend/verification-policy.test.mjs) |
| 兩份清單先後送到，哪份留下來？ | [`publishVerification`](../forward-verification.mjs#L592) 在同一筆寫入中先檢查重送，再依首次發布紀錄決定新版本的類別 | [交換順序](../tests/backend/demo-replay.test.mjs) · [並發與寫入失敗](../tests/backend/verification-publication.test.mjs) |
| 當時已經看得到清單了嗎？ | [`confirmVerificationPublication`](../server.mjs#L2686) 保存確認可讀的時間，與開始寫入的時間共同界定範圍 | [跨開盤的觀察](../tests/backend/verification-population.test.mjs#L49-L62) |
| 哪些訊號可以放在一起比較？ | [`summarizeMatureVerification`](../forward-verification.mjs#L463) 分開統計已成熟、未成熟與日期證據不足的樣本 | [五個獨立的合成案例](verification-review-template.md) |
| 如何保留原始觀察，又減少占用空間？ | [`verification-evidence.mjs`](../verification-evidence.mjs) 對重複證據做無損壓縮，日常摘要直接讀結果 | [完整性、原始格式與大小上限](../tests/backend/verification-compression-diagnostics.test.mjs) |

收盤排程預設每 10 分鐘檢查一次（`SCHEDULER=off` 可關閉）。兩市場收盤資料對齊後才進行正式採集。整批檔案延遲時，排程可以補採前一個交易日，會另記實際發布時間。長時間關機留下的缺口無法由最新收盤資料重建。

## 系統架構

| 檔案／目錄 | 責任 |
|---|---|
| `index.html`、`app.js`、`styles.css` | 七個主畫面、前端狀態與渲染、Canvas 圖表、桌面／手機樣式。原生 JS，無打包流程 |
| [appearance.js](../appearance.js)、[appearance.css](../appearance.css) | [看盤外觀](appearance.md)的偏好讀取、切換控制、色票、字級、間距和共用元件 |
| `server.mjs` | 原生 HTTP API、收盤資料與事件查詢、券商服務組裝、選股排程、交易商品查證與提交 |
| [trade-costs.mjs](../trade-costs.mjs) | 商品與當沖資格判定、手續費及證交稅估算 |
| [trade-ledger.mjs](../trade-ledger.mjs) | 驗證交易輸入、保留費稅來源、排序與遷移紀錄、重算權益股數 |
| [portfolio-accounting.mjs](../portfolio-accounting.mjs) | 重放帳本，計算加權成本、已實現損益、股利、交割日與個人成績單 |
| [trade-plan-policy.mjs](../trade-plan-policy.mjs) | 計畫狀態轉換、欄位與容量檢查、首次啟用的價差風險 |
| [trade-plans.mjs](../trade-plans.mjs) | 核對訊號來源、保留計畫修訂歷史、檢查備份中的版本與啟用紀錄 |
| [trade-review.mjs](../trade-review.mjs) | 按分配股數計算成交現金差額，標記失效的成交關聯，保存檢討紀錄 |
| [portfolio-risk.js](../portfolio-risk.js) | 核對持股市場、計算市值、未實現損益、集中度、部位規模、停損情境與交易紀律提醒 |
| [quote-quality.mjs](../quote-quality.mjs) | 正規化上市、上櫃、MIS、Yahoo 和富邦報價，區分成交、參考價與缺價 |
| [mis-feed.mjs](../mis-feed.mjs) | 全站共用請求佇列、額度、逐檔快取與當日最後成交 |
| [broker-credentials.mjs](../broker-credentials.mjs) | 驗證憑證路徑、加解密與遮罩，提交設定後釋放舊連線 |
| [broker-clients.mjs](../broker-clients.mjs) | 同帳號、同憑證版本共用一次 SDK 登入，隔離舊請求與新連線 |
| [broker-feed.mjs](../broker-feed.mjs) | 檢查同源、工作階段、連線版本與重連間隔，每帳號建立一條 SSE，最多 8 檔 |
| [broker-stream.mjs](../broker-stream.mjs) | 處理訂閱確認、逐筆過濾、心跳、斷線與資源釋放 |
| [fundamentals.mjs](../fundamentals.mjs) | 彙整月營收、季 EPS、估值與股利，維護歷史及新鮮度標示 |
| [institutional-flows.mjs](../institutional-flows.mjs) 和 [margin-trading.mjs](../margin-trading.mjs) | 分別解析上市、上櫃的法人買賣及融資融券報表，核對來源日期 |
| [daily-report.mjs](../daily-report.mjs) | 依日期合併相同請求，回查有明細的日期，再按使用者選股篩選 |
| [chip-signals.mjs](../chip-signals.mjs) | 彙整當沖統計、法人、信用交易及除權息提示，附上資料日期 |
| [market-risk.mjs](../market-risk.mjs) | 載入注意、處置、變更交易、停牌與下市名單，管理風險來源快取 |
| [surveillance-board.mjs](../surveillance-board.mjs) | 建立處置看板與每日快照，追蹤各來源更新失敗和沿用資料 |
| [close-policy.mjs](../close-policy.mjs) | 核對兩市收盤日與正式快照，判斷當日採集或前一交易日補採 |
| [close-scheduler.mjs](../close-scheduler.mjs) | 啟停計時器、合併重疊觸發、安排隔日沖與波段作業、失敗退避 |
| [verification-jobs.mjs](../verification-jobs.mjs) | 分批補驗候選池，依已保存的進度續跑，提交前重查發布版本 |
| [background-tasks.mjs](../background-tasks.mjs) | 追蹤背景工作，關機時等待作業及後續寫入 |
| [operational-summary.mjs](../operational-summary.mjs) | 讀取採集與補驗狀態，產生維護摘要 |
| [market-cache.mjs](../market-cache.mjs) | 主檔有效期、失敗退避、基本面來源狀態與上次成功資料 |
| [request-scheduler.mjs](../request-scheduler.mjs) | 合併相同查詢，限制單批工作併發數，維持結果順序 |
| [upstream-json.mjs](../upstream-json.mjs) | JSON 請求逾時與重試、SDK 操作等待上限 |
| [quote-providers.mjs](../quote-providers.mjs) | 整合官方與券商快照，選擇備援來源，回報缺檔、限流與資料品質 |
| [trading-calendar.mjs](../trading-calendar.mjs) | 載入成交日與開休市表，判斷年度覆蓋、例外開市及資料可信度 |
| [market-history.mjs](../market-history.mjs) | 處理上市、上櫃與備援日 K、指數歷史，按月份記錄查詢結果 |
| [dividend-schedule.mjs](../dividend-schedule.mjs) | 核對除權息公告的日期與比率，分市場保留最近成功的日程 |
| [corporate-actions.mjs](../corporate-actions.mjs) | 核對除權息結果表、月份覆蓋、撤回紀錄與持有期間的公司行動 |
| [price-adjustments.mjs](../price-adjustments.mjs) | 根據公司行動證據計算價格與股數還原因子，保留證據缺口 |
| [technical-analysis.mjs](../technical-analysis.mjs) | 還原日 K 後彙整週月 K，計算 MACD、均線、布林通道、ATR 與支撐壓力 |
| [overnight-strategy.mjs](../overnight-strategy.mjs) | 隔日沖候選池、分群評分、風險標籤與次日表現 |
| [swing-strategy.mjs](../swing-strategy.mjs) | 波段特徵、場景判定、交易計畫、淨盈虧比篩選及各場景排名 |
| [forward-verification.mjs](../forward-verification.mjs) | 凍結清單、處理更正、推進波段驗證、統計成熟樣本及比較候選池 |
| [verification-calendar.mjs](../verification-calendar.mjs) | 檢查官方月曆證據、找出下一個有交易證據的日期 |
| [verification-metrics.mjs](../verification-metrics.mjs) | 計算成本、持有損益、隔日沖統計與按日分群的信賴區間 |
| [personal-backup.mjs](../personal-backup.mjs) | 匯出本人的可攜資料，檢查檔案格式、版本、大小與內容校驗碼 |
| [restore-preview.mjs](../restore-preview.mjs) | 核對交易商品與費稅、檢查持股及成交關聯、計算差異與備註衝突 |
| [data-revisions.mjs](../data-revisions.mjs) | 讀取及遞增個人和共享資料版本，判定預覽是否過期 |
| [account-auth.mjs](../account-auth.mjs) | 登入、密碼變更、管理員帳號操作和復原前的身分複驗 |
| [auth-sessions.mjs](../auth-sessions.mjs) | 建立、查詢、撤銷工作階段，管理 Cookie、有效期和每帳號裝置上限 |
| [login-limits.mjs](../login-limits.mjs) | 在同一伺服器內依帳號和來源分別累計登入、改密碼和復原的驗證失敗 |
| [access-policy.mjs](../access-policy.mjs) | 判定路由與備註權限，寫入前再核對當下的工作階段和角色 |
| [personal-restore.mjs](../personal-restore.mjs) | 管理一次性預覽、在寫入佇列內複核版本、建立還原點及套用草稿 |
| [persistence.mjs](../persistence.mjs) 和 [writer-lease.mjs](../writer-lease.mjs) | 管理草稿佇列、原子寫入、備份復原與單一寫入者租約 |
| `verification-policy.mjs` | 判斷模型版本、發布識別、完整性和發布類別，不存取資料庫 |
| `stable-json.mjs` | 固定物件鍵排序，讓驗證模型、備份和交易計畫沿用同一套序列化格式 |
| `demo/` | GitHub Pages 靜態展示，含[發布順序重播](https://kuotunyu.github.io/stock-cockpit/)、操作影片和[行情更新實驗室](https://kuotunyu.github.io/stock-cockpit/lab.html)。兩個展示都用合成資料，無須連線到看盤伺服器 |
| `sw.js`、`manifest.json`、`icon.svg` | PWA 安裝與離線外殼；API 仍需連線 |
| `lucide.min.js`、`fonts/` | 自架圖示與字型；授權分別保留於程式檔頭及字型目錄 |
| `scripts/`、`start.bat` | 啟動、LAN、密鑰產生、外部備份、覆蓋率與日期體檢 |
| `tests/`、`.github/workflows/` | 離線回歸、上游契約檢查、push／PR 與每日可靠性檢查 |
| `docs/assets/` | README 使用的介面截圖 |
| `.data/`（不進版控） | 主資料庫、備份、基本面累積、風險快取與處置歷史 |

```mermaid
%%{init: {'themeVariables': {'fontSize': '22px'}}}%%
flowchart TD
    UI["PWA 前端 (app.js / sw.js 離線殼)"] --> API["Node.js 原生 HTTP 網關 (server.mjs)"]
    API --> ENG["選股與策略前向驗證引擎"]
    API --> LEDGER["交易帳本 v2 (有效日期稅則)"]
    ENG & LEDGER --> Q["Copy-on-Write 交易佇列"]
    Q --> DB[("JSON 主資料庫 & 自動備份")]
    ENG --> UP["TWSE / TPEx / 期交所 官方資料源"]
    API -.-> FUBON["富邦行情 SDK (只讀行情)"]

    style Q fill:#fff9db,stroke:#f59f00,stroke-width:2px
```

## 盤中報價的時間

上方狀態列平時顯示[各批回應中最新的產生時間](../app.js#L6894)，個股明細顯示[這一檔的報價時間](../app.js#L12977)。兩者可能不同。舉例來說，10:04 收到的回應可能含 10:00 的價格。點頂欄時間可開啟[行情連線與延遲](../app.js#L16443)，分開檢查三種時間。

- **查詢耗時**從瀏覽器送出請求量到收齊並解析本輪全部批次，含伺服器處理時間。最近 20 次成功查詢只保留在目前分頁的記憶體，切換來源後重新計算。
- **上次回應**從最近一輪成功取得的個股回應算起。單輪等待滿 20 秒、官方模式盤中距上次回應滿 30 秒會在前景更新時提示。裝置離線與 API 失敗分別顯示。恢復連網後，官方模式盤中會嘗試補查，券商模式仍需手動查詢。
- **報價距今時間**用校正後的目前時間減去每檔報價時間，校正依據是 API 回應的 `Date` 標頭。盤中顯示中位數、最久時間及超過兩分鐘的檔數。備援與參考價、缺價、時間不明或超前逾 2 秒分開計數。主機時鐘、成交頻率和上游快取都會影響結果，無法由此推算交易所到使用者的純傳輸延遲。

| 使用情境 | 何時查詢 | 可能看到的資料 |
| --- | --- | --- |
| [官方資料，分頁在前景](../app.js#L15509) | 程式的[台股輪詢時段](../app.js#L5126)為交易日 09:00 至 13:35，每 10 秒嘗試一次。上一輪還沒結束時跳過，回到前景時補查 | 已追蹤的個股。夜盤只更新市場摘要 |
| [官方資料，分頁在背景](../app.js#L3010) | 盤中最快每 30 秒一次，瀏覽器可能進一步延後 | 只查有待觸發提醒的股票。關閉瀏覽器後沒有伺服器推播 |
| [富邦逐筆](../app.js#L12739) | 從個股明細開啟單檔或從自選頁訂閱最多 8 檔 | [同站登入端點](../broker-feed.mjs)用 SSE 轉送[券商 WebSocket 成交](../broker-stream.mjs)，逐檔確認、去重、顯示與判斷提醒 |
| [券商快照](../app.js#L12430) | 切到富邦模式後須手動重新整理 | 後端[逐檔查詢](../quote-providers.mjs#L311)個股行情，查詢失敗可能退回官方來源 |

**提醒監看。** [判定時效與漏報風險](alert-monitoring.md)來自各條提醒在本分頁實際完成的判定。最近一次有效時間和最近一段盤中缺口保存在記憶體，不改變提醒同步格式。

**前端分批。** 官方行情每批最多 100 檔。成功批次可立即更新與判定提醒，失敗批次保留舊價並標記缺價。詳見[逐批更新與故障對照](quote-incremental.md)。

**上游查詢與快取。** 多人追蹤同一檔時，[伺服器](../mis-feed.mjs#L16)會共用 MIS 快取。前景首批最多 25 檔優先股從送出起算 9.5 秒，其餘從收到回應起算 10 秒。詳見[盤中取樣與快取測試](quote-latency.md)。每批最多 50 個行情頻道。請求額度最多累積 3 批，每 2.5 秒補 1 批。超過額度或請求失敗時，可能[沿用抓取未滿 5 分鐘的資料](../mis-feed.mjs#L182)。這個期限從抓取時計算，無法限制成交距今多久。

**自選股工作區**保留每日漲跌幅和成交量排序，另提供三個[盤中篩選](../app.js#L4994)。同一檔股票可以符合多項條件。

- 「本輪變價」比較同一來源連續兩輪前景查詢的有效價。初次載入、切換來源、查詢失敗、缺價或超過兩分鐘都會中斷比較。只在記憶體保留最近一輪的有效盤中報價和變化量。
- 「接近提醒」取尚未碰到目標、距離不超過目標價 1% 的待觸發提醒。有多筆時顯示價差最小的一筆。這個篩選不改動到價判斷。
- 「報價待查」列出缺價或盤中需確認的股票，例如收盤備援、過舊、時間不明或本輪未回傳。尚未載入的代號另列於篩選下方。管理時，離開篩選結果的股票會取消勾選。

**盤中變價與提醒中心**

[盤中變價提示](../app.js#L6329)只在新一輪資料到達後短暫標示價格，紅框表示較前一輪上漲，綠框表示下跌。每日漲跌幅仍以原基準計算。切換排序和重繪不重播，系統設定減少動態效果時不播放。

[提醒中心](../app.js#L6425)依每筆提醒分別計算距離，接近目標是等待中的子集。同一檔有多筆提醒時，自選股列只顯示最接近的一筆。桌面通知測試需要既有權限，試聽與測試都不改動提醒紀錄。

[行情與提醒核心](../quote-alert-core.js) 接收明確的時間和上一筆樣本，不讀取網路、DOM 或分頁狀態。[呼叫端](../app.js#L2879) 根據回傳值保留、替換或清除樣本，收到觸發紀錄才更新提醒歷史並通知。可執行 `node --test tests/frontend/quote-alert-core.test.mjs`，直接檢查時間邊界與重複封包。

[穿越判斷](../quote-alert-core.js#L130)只比較同一提醒、來源和台北交易日的有效樣本。向上穿越的條件為前價 < 目標價 ≤ 新價，向下則為前價 > 目標價 ≥ 新價。兩次觀測和報價時間各自最多相隔 60 秒，前筆也須在兩分鐘時效內。報價時間相同或倒退時不推進基準。缺價、請求失敗、離線、重新啟用和帳號切換會清除基準。基準只存在分頁記憶體，因此重開後第一筆只用於取樣。一般到價提醒仍依單筆價格判斷。

[提醒紀錄](../server.mjs#L582)隨帳號提醒同步和備份，每條由新到舊保存最近 10 次。記錄觸發時間、成交價、報價時間、來源，穿越再記前筆報價與時間。時間差是校正後的判斷時間減去來源報價時間，包含輪詢等待和主機時差。報價略為超前時，以報價時間作為觸發時間。舊紀錄只有觸發時間時不補造價格。重新啟用保留紀錄並重設起算時間，刪除提醒會一起刪除紀錄。各分頁獨立判斷，多分頁同時開啟時可能各自通知。

**個股明細。** [明細面板](../app.js#L12910)的區間位置以當筆報價的低點為 0%、高點為 100%。例如低點 100、高點 110、報價 106，位置是 60%。價格越界、缺值、高低相同或盤中報價過舊時不畫位置。收盤資料另標「收盤位置」。開高低和昨收缺值時顯示 `--`。編輯提醒或備註時，輪詢仍刷新報價與圖表，同檔表單保留原輸入。

**技術分析。** 主圖、成交量、MACD 與 OHLC 表共用同一段歷史資料。切換近 30 根、近 60 根或全部只改變顯示範圍，均線與 MACD 沿用完整資料計算的結果。[逐根查價](../app.js#L10144)只移動游標、更新讀數，右軸仍顯示最新值。切換股票或週期時，載入中的圖表會清除舊讀數。從主圖按「設提醒」只會選定股票，目標價由使用者輸入，避免把歷史還原價誤當成盤中報價。

**價格來源與缺值。** `sourceKind` 描述資料通道，`priceOrigin` 記錄實際取價欄位。前端按當輪價格與同筆基準價補算缺少的漲跌幅，缺基準就顯示 `--`。當整批成功但某檔缺列或缺價，保留前次快照及其時間、標示缺價並清除該檔可用的風險估值。缺少開高低時不使用走勢樣本填補。MIS 暫時缺價時[沿用當日最後成交](../mis-feed.mjs#L78)，同來源較舊的報價不覆蓋較新的，見[價格不會倒退](quote-latency.md#價格不會倒退)。

| 取價欄位 | 用途 |
|---|---|
| `broker-stream` | 逐筆成交的提醒紀錄，獨立於快照與持股估值 |
| `mis-z`、`broker-last` | 成交欄，可進入時間與到價判斷 |
| `mis-pz`、`mis-oz` | [MIS 其他價格欄](../quote-quality.mjs#L137)，保守標示為參考價，不當作成交紀錄或風險估值 |
| `yahoo` | [當日 Yahoo 備援](../quote-providers.mjs#L129)，採用自己的時間 |
| `daily-close`、`broker-close` | 官方或券商收盤價 |
| `missing` | 來源沒有可用價格 |

**價格與提醒。** [到價判斷](../quote-alert-core.js#L29)會排除非當日、參考價、Yahoo 備援、收盤與缺價。舊版未帶 `priceOrigin` 的回應仍依原有來源與時效判斷，更新時請一併重啟後端及重新整理頁面。[逐筆檢查](../quote-alert-core.js#L71)時，報價早於提醒建立時間、超過兩分鐘、缺少時分或超前校正後時間逾 2 秒都不觸發。提醒會留待下一筆合格報價。兩分鐘是介面採用的門檻，不能保證上游延遲。成交清淡時，舊報價也可能只是近期沒有新成交。

[限速與快取測試](../tests/backend/mis-budget.test.mjs) · [切回前景](../tests/frontend/render-lifecycle.test.mjs) · [背景提醒](../tests/frontend/background-price-alerts.test.mjs) · [資料抵達後的畫面更新耗時](quote-bulk.md)

## 交易佇列與寫入時序

[持久化引擎](../persistence.mjs) 管理寫入佇列、檔案替換、每日備份與復原。[伺服器](../server.mjs) 負責資料遷移、授權、版本檢查和關機時排空工作。主檔讀取遇到 I/O 錯誤時直接回報失敗，只有 JSON 解析失敗才嘗試從備份復原。

帳本與選股證據共用一份 JSON。啟動時先取得[寫入租約](../writer-lease.mjs)，避免同一台主機上的兩個程序同時寫入相同檔案。程序內的 [`commitDbMutation`](../persistence.mjs#L67) 依序從已提交的資料製作草稿，保存成功後才發布。這讓備份和本機啟動容易管理，也讓每次寫入的成本隨整份資料增長。多台主機不能共用同一份資料同時寫入。

```mermaid
%%{init: {'themeVariables': {'fontSize': '22px', 'actorFontSize': '20px', 'messageFontSize': '18px', 'noteFontSize': '18px'}}}%%
sequenceDiagram
    autonumber
    participant UI as 前端 Web / PWA
    participant API as Node.js HTTP 網關
    participant Queue as Copy-on-Write Queue
    participant DB as JSON 主資料庫 / 備份

    UI->>API: 1. 提交交易/帳本異動 (如: 新增買進紀錄)
    API->>Queue: 2. 派送寫入佇列 (程序啟動時已取得 Writer Lease)
    Queue->>Queue: 3. 從已提交資料建立 Draft，重驗權限與 rev
    Queue->>DB: 4. 必要時備份，再寫暫存檔、fsync、rename
    DB-->>Queue: 5. 寫入確認 (fsync)
    Note over Queue,DB: 每日備份與復原前還原點各保留 14 份<br/>寫入失敗丟棄 Draft，已提交資料不變，回傳 503
    Queue-->>API: 6. 發布新版資料庫快取
    API-->>UI: 7. 回應 200 OK 與更新後帳本損益
```

### 伺服器存好了，瀏覽器卻沒有收到回應

[前端的 `putConfirmedResource`](../app.js#L1538) 保留原本送出的內容和版本號。斷線後先重新讀取，資料版本沒前進時會保留草稿。版本前進也可能只是另一分頁做了修改，仍要逐筆核對。

例如把手續費從券商實收 0 元清成空白，送出的 JSON 會省略費用欄位。收到較新的帳本時，[核對邏輯](../app.js#L3831) 會確認那一筆已經改回估算。若另一分頁只是新增交易，原本的 0 元仍在，畫面就會提醒衝突並保留草稿。

[真實 HTTP 提交後模擬回應遺失](../tests/backend/write-confirmation.test.mjs) · [模擬另一分頁修改的表單測試](../tests/frontend/write-outcome.test.mjs#L31-L80) · [並行寫入與失敗隔離](../tests/backend/transaction-stress.test.mjs)

## 策略驗證與選股引擎

系統內建兩套收盤策略引擎。另有盤中選股與注意／處置看板，各自使用不同資料範圍：

| 策略引擎模組 | 選股特徵與演算法 | 驗證機制與對答案邏輯 |
|---|---|---|
| **隔日沖選股引擎 (Overnight)** | 以還原權息後的日 K 分三群：強勢續攻（漲 3～9.5%、量比 ≥1.5、收在高檔、站上 MA5/MA20）、爆量高危（量比 ≥3 且振幅大或收盤轉弱）、回檔轉強；候選池為日量 ≥100 張的普通股依動能取前 260 檔。注意／處置與法人資料只做標示，不進判定 | 伺服器排程在兩市場整批收盤對齊後凍結快照，之後以官方認定的實際下一交易日對答案；成績單按模型分開開盤／收盤價格觀察與假設含息損益，主卡採有效日分母，附以日為叢集的信賴區間與大盤季線上／下分層 |
| **波段選股雷達 (Swing Strategy)** | 全市場日量 ≥500 張的普通股取前 240 檔，掃中軌攻防與上軌續攻；每檔附進場（當日收盤）、結構停損、目標與扣成本後的淨盈虧比（≥1 才上榜），價位套台股升降單位 | 最多追蹤 15 個實際交易日：開盤價優先，同日雙觸保守記停損，跌停鎖死順延出場。除權息有可用官方基準即調整，未解決或缺日 K 則停等。主比較限訊號日後滿 15 個官方交易日的成熟連續競價觀察，各欄滿 20 筆有效值才顯示比例；淨獲利率與達標率分開，次開觀察與分盤樣本另列 |
| **盤中選股** | 只篩選目前載入的觀察池（自選、搜尋與已載入訊號等）；盤中每 10 秒輪詢更新 | 是本機即時粗估，不是全市場收盤策略或前向驗證 |
| **注意/處置股票看板** | 即將處置、處置中、即將出關、鉅額、注意、全額交割六分頁 | 以本機每日快照比對「新進／連 N 天／出關」，比不了時明講判定中而非印 0 |

隔日沖正式快照與波段驗證單會保留歷史；預設成績單仍分別讀取目前公式最近 260 份快照與近 90 日驗證單。隔日沖四個主要比例各依該欄有效日期計算門檻；未滿 20 日顯示累積進度，全缺顯示未知，達門檻的合法零值顯示 0%。卡片的歷史回測只回看今天入選的股票，有取樣偏誤，應與前向驗證分開解讀。注意／處置股預設保留並標示，可切換隱藏；停牌／下市股不進候選池。

成績單裡的「20」不是通用門檻。波段主比較先等訊號日後滿 15 個官方交易日，已結案但未成熟的觀察仍不進成熟母體；淨獲利率、達標率及平均淨報酬再各看自己的有效欄位，兩種比例須滿 20 筆有效樣本才顯示。信賴區間則另需該欄至少 20 個不同有效日期。成熟觀察若缺少該欄資料仍顯示未知，不能借用其他欄的筆數或日期。

正式發布固定掃描範圍：隔日沖 260 候選／每群 20；波段 240 候選／所有場景／每場景 40。首次完整發布可為零訊號；全部來源失敗或未完成採集不算完整零訊號。UI 場景與顯示筆數不改發布母體，研究參數另存 revision。後到資料、重算與手動 refresh 可以留下更正，但不改原正式 signalId、原計畫與首次發布時間。

新版正式訊號採每筆 1 股的假設含息持有，明列股利應收、已收、公司行動覆蓋與近似成本；舊價格觀察按原模型分列。完整含息損益、0／10／25／50 bps 額外成本情境及 netR 各有有效分母，未知不補成 0。這些觀察都不是可成交回測、個人實際損益或帳戶資產曲線。

「分母、模型與來源」可展開採集完整度、正式 issued 四種狀態、各模型與同期間凍結候選池比較。波段候選池基準固定第 1 日開盤到第 15 日收盤，與提前停損／達標及含息結果分開。來源不足保留 pending，補驗不跳過缺少證據的交易日，既有 final 證據不自動改寫。

新完成的候選池 benchmark memo 以無損壓縮保存重複證據，摘要仍直接讀已完成結果；候選清單、來源、原始觀察與模型不裁剪。舊 raw memo 不自動轉換，歷史及備份仍會增長。完整契約、欄位、更新限制見[驗證模型與證據保存](verification.md)，離線量測方式見[測試指南](../tests/README.md)。

[自選股儲存效能實測](performance.md) 比較同一批證據用兩種格式保存時，主檔大小、背景寫入期間的讀寫延遲和重新啟動時間如何變化。

## 交易帳本 v2 稅則與損益試算

庫存損益頁另有「我的成績單」：量的是你自己的成交（不是系統訊號）——本月／今年已實現、勝率、獲利因子、每筆平均、最長連虧、今年費稅與股利入帳、最近 12 個月逐月表，全部由伺服器從帳本算好回傳，未滿 20 筆只顯示累積中。最近兩週的成交會在最上面列出 T+2 交割款（買進應付價金＋手續費、賣出應收價金−費稅；開休市表未載入時只跳週末）。交易紀錄右上可匯出「帳本 CSV」與「已實現 CSV」（UTF-8 含 BOM，Excel 直接開）。成績單裡可設兩條停手線：本月虧損上限（元）與連虧停手（筆），存在這台裝置，達到就在庫存頁與隔日沖總覽顯示紀律提醒、記完賣出也會提醒；另有「今年稅務估算」（單筆 ≥ 2 萬股利的二代健保補充保費 2.11%、合併計稅 8.5% 可抵減上限 8 萬、28% 分離課稅、證交稅與手續費合計），皆為估算、非申報依據。

交易帳本依買賣時間重放紀錄，以加權平均成本計算持股與已實現損益，並處理股利、配股與現金增資：

- **有效日期化稅則**：依成交日期、商品分類與使用者確認的當沖配對股數估算；分類不明或資格不足會要求覆核。
- **券商手續費折讓**：內建單一預設估算方案，可自訂折數；實際券商或手填費稅（包括 0 元）優先。
- **歷史修正與來源保留**：可新增、修正或刪除交易。經濟內容未變時保留原費稅；修改成交日期、價格、股數等內容時，估算金額由後端重算。
- **目前邊界**：沒有自動當沖配對、先賣後買或多券商帳戶費率引擎；有欄位不代表已自動驗證資格。

## 介面圖集

以下畫面於 2026 年 12 月 29 日以 Chromium 擷取，使用 12 月 28 日的合成行情。帳號和券商逐筆成交均為模擬資料。點圖可看原尺寸。安裝專案測試相依套件及 Playwright Chromium 後，在專案根目錄執行 `node scripts/capture-readme.mjs` 可重新擷取桌面與手機畫面。

| 盤中選股 | 自選股工作區 |
| --- | --- |
| [![盤中選股](assets/screen-screener.png)](assets/screen-screener.png) | [![自選股](assets/screen-watchlist.png)](assets/screen-watchlist.png) |
| **技術分析與兩點比較** | **隔日沖總覽** |
| [![技術分析](assets/screen-technical.png)](assets/screen-technical.png) | [![隔日沖總覽](assets/screen-overnight.png)](assets/screen-overnight.png) |
| **策略雷達** | **處置看板** |
| [![策略雷達](assets/screen-strategy.png)](assets/screen-strategy.png) | [![處置看板](assets/screen-surveillance.png)](assets/screen-surveillance.png) |

### 手機版

[隔日沖總覽](assets/mobile-overview.png) · [自選股](assets/screen-mobile.png) · [個股明細](assets/mobile-detail.png) · [技術分析](assets/mobile-chart.png) · [放大 K 線](assets/mobile-zoom.png) · [富邦逐筆](assets/mobile-stream.png) · [提醒中心](assets/mobile-alerts.png)
