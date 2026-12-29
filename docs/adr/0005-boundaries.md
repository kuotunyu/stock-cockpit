# ADR 0005　先抽離可獨立驗證的規則，保留原有入口

**逐步採用**　／　模組邊界與交付

`server.mjs` 和 `app.js` 仍是兩個大型入口。前者協調 HTTP、外部資料、排程與提交，後者協調畫面狀態、事件和渲染。直接按檔案長度切段，可能讓同一份可變狀態分散到更多地方。優先挑出輸入、輸出與副作用可以說清楚的部分。

## 已經拆出的邊界

| 模組 | 它負責 | 呼叫端仍負責 |
| --- | --- | --- |
| [verification-policy.mjs](../../verification-policy.mjs) | 判斷發布範圍、完整性與模型身分 | 在最新草稿內查重、提交、確認可讀 |
| [verification-evidence.mjs](../../verification-evidence.mjs) | 驗證證據的壓縮、解碼與檢查 | 選擇保存時點、備份與復原 |
| [portfolio-risk.js](../../portfolio-risk.js) | 讓前後端共用報價證據與風險計算 | 取得部位、計畫與行情，決定介面呈現 |
| [quote-alert-core.js](../../quote-alert-core.js) | 判斷報價時效、時鐘偏差與價格穿越 | 保存樣本、處理斷線、更新畫面與通知 |
| [quote-renderer.js](../../quote-renderer.js) | 比對格式化後的欄位、重用節點並按新排名搬列 | 產生顯示資料和模板、處理空清單與焦點 |
| [persistence.mjs](../../persistence.mjs) | 管理草稿佇列、原子寫入、每日備份與 JSON 壞檔復原 | 提供已遷移的資料、業務規則和租約狀態 |
| [writer-lease.mjs](../../writer-lease.mjs) | 驗證實際路徑、取得及釋放寫入租約 | 決定失鎖時如何停止服務 |
| [broker-stream.mjs](../../broker-stream.mjs) | 過濾成交、管理單一訂閱與心跳 | 提供連線、授權檢查和資源釋放回呼 |

不同模組需要不同測法。發布分類可直接傳入一組資料；串流具有生命週期，應用可控的連線與時間驗證。[故障實驗室](../../replay/fault-engine.mjs)把記憶體連線接到同一個 `streamTrades`，可以重播重複序號與斷線。這項驗證不涵蓋真實券商連線。

## 為何暫時保留兩個入口

整批改為前端模組會同時改動腳本載入、全域名稱、測試注入與展示頁。把後端拆成多個獨立服務則需要另外處理跨程序提交、授權和部分失敗。現階段先把規則變成可單測的模組，維持現有部署方式。代價是入口仍然很大，新增功能仍須追蹤共用狀態與初始化順序。

## 第一階段實作

原先的 [alertObservation](https://github.com/kuotunyu/stock-cockpit/blob/67b47ea62b26fba325c8ff1c590949c08d1cc504/app.js#L2854) 直接讀寫分頁的取樣表。[evaluateAlert](../../quote-alert-core.js#L130) 改由呼叫端傳入提醒條件、上一筆樣本、本筆成交、來源與校正後時間，回傳下一筆樣本與觸發紀錄。[checkPriceAlerts](../../app.js#L2864) 負責更新取樣表、寫入歷史及通知。前景、背景和重播沿用同一條判定路徑。

合併前，讓新舊邏輯跑過相同的事件序列，逐步比對取樣基準、觸發時間與次數。若有差異，保留舊路徑並縮小改動。新增後端檔案要檢查[版本指紋清單](../../server.mjs#L1516-L1523)，新增瀏覽器資產要檢查[外殼與展示交付](0001-frontend.md)。

[日期工具拆分](https://github.com/kuotunyu/stock-cockpit/commit/38148d3791507b3db1d126535cd48d8b8a05279c) · [發布規則拆分](https://github.com/kuotunyu/stock-cockpit/commit/78c7f8cdb3596bf7d623ab3d8635e8191d920502)

## 第二階段實作

[renderRows](../../app.js#L9080) 在同一個時間點產生整批顯示資料。只有盤中選股頁的背景更新嘗試增量寫入。渲染引擎以股票代號對應舊列，各實例的 WeakMap 只記住自己建立的節點。代號重複或缺少對應快取時，呼叫端使用相同模板整表重畫。

[行情實驗室](../../demo/lab-model.mjs) 與正式頁面共用最長遞增子序列演算法。實驗室使用精簡列，時間數字不能直接套用到完整頁面。[獨立測試](../../tests/frontend/quote-renderer.test.mjs) 用另一種演算法核對最多七列的排列，並檢查新增列、快取隔離與重複代號。

## 第三階段實作

每個伺服器實例只建立一組寫入租約和一個持久化引擎。引擎在讀取最新版本前和草稿送交儲存前各檢查一次租約。租約失效時，正式服務立即終止。關機流程仍由伺服器協調，等待載入、交易、檔案寫入和其他背景任務排空後才釋放租約。

[寫入確認](0003-write-outcomes.md) 跨越兩個邊界。引擎只在儲存成功後發布草稿，HTTP 層仍負責身分與版本衝突。若回應遺失，瀏覽器依原請求和讀回的內容核對結果。[隔離測試](../../tests/backend/persistence-engine.test.mjs) 不啟動 HTTP 服務也能驗證排隊及失鎖行為。

## 第四階段實作

正式清單的建立和更正由[前向驗證引擎](../../forward-verification.mjs)處理。它可以修改呼叫端傳入的草稿，無法自行發布到正式資料庫。伺服器負責取得上游證據、提交及確認可讀時間。兩次寫入仍然分開，原因見 [ADR 0004](0004-publication.md)。

[交易日證據](../../verification-calendar.mjs)和[成本與統計](../../verification-metrics.mjs)可以單獨測試。比較候選池時，跨月期間的每個月都要有足夠證據。即使進場與出場報價都有，缺少前月月底的覆蓋紀錄仍需等待補證。

## 第五階段實作

[價格判定](../../quote-quality.mjs)只處理傳入的資料。以昨天的收盤快照搭配今天的 Yahoo 成交為例，昨天的量和漲跌基準都不能沿用。缺少今日基準就保留未知，避免把兩天的變動算成一天。

[供應商模組](../../quote-providers.mjs)決定何時查備援。伺服器只建立一個 [MIS 佇列](../../mis-feed.mjs)，讓看盤、提醒和處置看板共用額度。每位使用者各建一個佇列會讓上游請求量隨人數增加。額度用完時，這輪跳過的股票也不轉查 Yahoo。

伺服器保留憑證讀取、SDK 連線管理與官方收盤資料載入。測試可以另建獨立實例，注入固定時鐘及合成回應，重現亂序和跨日情境。

## 第六階段實作

[價格還原](../../price-adjustments.mjs)透過伺服器傳入的查詢函式讀取公司行動證據。同一輪計算只解析一次，調整價格與標示事件共用同一份結果。[技術分析](../../technical-analysis.mjs)先還原日 K，再彙整週 K 和月 K。例如週一收 100、週二除息後收 90，若還原因子是 0.9，週一的 100 會先調整為 90。先彙整就會把兩種價格基準混在同一根 K 線。

兩套策略共用指標與還原規則，分開決定誰能入選。[隔日沖](../../overnight-strategy.mjs)按分群排名，同分看漲跌幅。[波段雷達](../../swing-strategy.mjs)先篩淨盈虧比，再按場景排名，同分看計畫的毛盈虧比。兩者都不負責網路查詢或寫入正式清單，資料不完整時仍由伺服器檢查發布條件。

## 第七階段實作

[交易帳本](../../trade-ledger.mjs)保留每筆成交當時的費稅與來源，缺少金額才按適用規則[估算費稅](../../trade-costs.mjs)。例如手續費明確填 0，不能改填最低費。伺服器負責查證官方商品分類和提交，單獨重放帳本不需連線或開啟資料庫。

[持股會計](../../portfolio-accounting.mjs)以交易紀錄重算加權成本和已實現損益。[持股估值](../../portfolio-risk.js)才需要畫面上的行情。如果兩檔持股各花 10 萬元，只有一檔有報價且市值 11 萬元，有報價部位的報酬率為 10%。另一檔保留成本，市值與未實現損益維持未知。

[可手算的案例](../../tests/backend/portfolio-accounting.test.mjs)以 220,060 元買進 2,000 股，賣出 500 股的淨收入為 64,775 元。結轉成本 55,015 元，已實現損益 9,760 元，剩餘成本 165,045 元。配股及應收股利另行核對。

## 第八階段實作

[交易計畫](../../trade-plans.mjs)的日常保存與備份還原共用[狀態轉換規則](../../trade-plan-policy.mjs)。草稿可以取消或啟用，已啟用的計畫可以移動停損、結案或取消。結案後仍能補寫[成交檢討](../../trade-review.mjs)，但不能回頭修改進場條件。

以[部分成交案例](../../tests/backend/trade-plan-engine.test.mjs)為例，計畫進場價 100 元、停損 95 元、數量 1,000 股。首次啟用的價差風險為 5,000 元。後來只關聯 400 股成交，成交價 100 元，對應的原始風險為 2,000 元。即使把停損移到 101 元，這兩筆歷史數字也不變。當前持股回落至停損價的情境由[風險模組](../../portfolio-risk.js)另外估算。

如果來源成交被刪除或更正，檢討頁保留原始快照並標示失效，現金差額只計入仍有效的分配。缺少股利與公司行動的完整證據時，計畫報酬與淨 R 維持未知。

## 第九階段實作

[個人備份](../../personal-backup.mjs)只匯出本人的可攜資料。SHA-256 校驗碼可檢查檔案內容是否改變，無法證明檔案來自誰。[預覽](../../restore-preview.mjs)仍會重新核對交易、持股、計畫與共享備註。舊版 v1 沒有交易計畫，復原時保留現有計畫。v2 會取代計畫，匯入的歷史標為未驗證。

[復原流程](../../personal-restore.mjs)把預覽綁定帳號、登入工作階段與[資料版本](../../data-revisions.mjs)。同一工作階段只保留最新預覽，每份有效 10 分鐘。全站最多存 8 份，新增第 9 份才淘汰最早一份。提交後不能重播。預覽期間若另一分頁改了自選股或共享備註，重新預覽才能繼續。

提交進入寫入佇列後，伺服器再次確認登入狀態、密碼與資料版本。寫入前先在本機建立完整資料庫還原點，獨立保留最近 14 份。若建立期間資料庫持續變動，最多嘗試 3 次，再失敗就中止。只有主檔寫入成功才發布草稿。

[瀏覽器驗收](../../tests/browser/personal-restore.test.mjs)下載包含 2330 的備份，再把清單改成 0050。預覽後讀回仍是 0050，確認復原後才變回 2330。

## 第十階段實作

使用者按下「儲存」到伺服器真正寫入之間，另一台裝置可能已登出或重設密碼。[存取政策](../../access-policy.mjs)分兩次判定。路由先決定訪客能否進入，排到寫入時再從草稿讀取有效的工作階段、帳號和角色。若工作階段失效便回傳 401，若管理權已撤銷便回傳 403。未定義的路由模式會拋錯，不會呼叫處理函式。

登入時還沒有工作階段。[帳號服務](../../account-auth.mjs)會在寫入佇列內核對先前驗證的密碼雜湊，確認帳號仍存在且密碼未變更，才建立 [Session](../../auth-sessions.mjs)。測試能控制時鐘，直接檢查到期前一毫秒與到期當下。

登入、改密碼與復原共用同一組[失敗計數](../../login-limits.mjs)。成功登入只清除該帳號的計數，來源計數仍保留。計數存在單一程序的記憶體，重啟後歸零。HTTP 請求解析、可信代理設定、回應與券商連線清理留在伺服器。

[瀏覽器測試](../../tests/browser/auth-session.test.mjs)在隔離的伺服器開啟全站登入，從登入表單進站，重新整理後從帳號管理登出。每個尺寸都核對自選股 API 的狀態碼依序為 401、200、401。

## 第十一階段實作

假設 A 正在登入，使用者更新了憑證，B 隨即登入成功。若 A 的回應最後才抵達，單靠帳號識別就可能讓 A 覆蓋 B。另一個風險是 A 的快照查詢失敗，清理動作跟著關掉 B。

[連線管理](../../broker-clients.mjs)在等待 SDK 前先登記本次連線，同帳號、同版憑證的請求共用登入結果。每次非同步初始化回來都要確認這筆連線仍是目前那筆，且[憑證](../../broker-credentials.mjs)版本仍有效。快照失敗時只清理原先使用的 REST client。測試控制登入完成順序，不依賴網路快慢。

[串流入口](../../broker-feed.mjs)沿用每帳號一檔、五秒重連間隔的限制。登出只關閉該工作階段的訂閱。收到訊息與心跳時也要確認工作階段、憑證版本和連線仍有效。[逐筆處理](../../broker-stream.mjs)負責訂閱、過濾與斷線清理。模擬 SDK 可重現上述順序，實際券商授權、盤中延遲和可用性仍待實測。

## 第十二階段實作

假設法人明細依序收到日期 A、B、A 三個請求，且第一筆還沒完成。[排程模組](../../request-scheduler.mjs)讓兩個 A 共用尚未完成的工作，B 可獨立執行。處置看板也沿用這個機制，公開端點仍只接受當日查詢。每種資料各自管理查詢鍵，法人與融資券即使日期相同也不會共用結果。工作結束時只移除自己的紀錄，失敗後可再次查詢。

[市場資料快取](../../market-cache.mjs)負責決定何時可重用已完成的結果。主檔失敗時暫緩重試，基本面遇到空回應時保留上次成功的資料並標記 stale。若沒有舊資料則標記 unavailable。股利公告仍獨立判斷兩個市場的覆蓋狀態，MIS 的 [請求額度與時效](../../mis-feed.mjs)維持原設定。

[上游請求](../../upstream-json.mjs)預設 20 秒逾時。只有選用重試的路徑預設會在 900 毫秒後再試一次。收到標頭後讀取 JSON 仍可能逾時，錯誤會標明來源主機。SDK 操作的等待上限只控制呼叫端等多久，不保證底層工作已取消。

[離線測試](../../tests/backend/market-runtime.test.mjs)同時發出 20 個同來源的基本面查詢，核對載入函式只執行一次。這個數字描述測試情境，實際上游請求量仍取決於各來源的分批、快取與重試。

## 第十三階段實作

[交易日曆](../../trading-calendar.mjs)區分實際成交日、官方排定開休市與週末推估。若只有前一年的休市表，下一年平日的開市狀態維持未知。來源缺日期不能套用日期工具的「今天」預設值。休市表缺一列就可能誤判開市，因此遇到無效日期時整批拒收，沿用上次成功資料並標示降級，若沒有舊資料則回報不可用。

[歷史行情](../../market-history.mjs)的判準不同。月資料中若有一列缺日期，仍保留其他可核對日期的日 K。查詢要求來源證據時，會使用獨立的嚴格快取。月資料有列卻全無有效日期時，記為查詢失敗。只有符合各市場空資料契約時才標記確認空月。這個差異會影響前向驗證是否應重試。

[公告日程](../../dividend-schedule.mjs)與[公司行動結果](../../corporate-actions.mjs)各自檢查來源。公告缺日期時不以今天建立事件，已撤回的公告保留稽核紀錄，排除於歷史價格還原。伺服器仍管理歷史檔案的讀寫，模組在查詢時讀取目前的歷史資料，避免沿用載入前的舊物件。

## 第十四階段實作

兩位使用者同時要求同一天的法人明細，一位看 2330，另一位看 5347。[共用日報查詢](../../daily-report.mjs)只抓一份全市場資料，在回傳前才分別篩選。法人與融資券各自持有快取，期限分別是 5 與 10 分鐘。查詢日無有效列時最多往前找 6 個日曆日，保留要求日期和實際採用日期。查不到資料的原因可能是發布時間或上游失敗，因此警告只說明未取得資料。

[法人](../../institutional-flows.mjs)與[信用交易](../../margin-trading.mjs)各自解析兩市場欄位。來源明示的報表日期若與查詢日不符，該市場回報警告，其他市場有效列仍可用。沒有明示日期的端點沿用查詢參數。[籌碼標籤](../../chip-signals.mjs)保留來源日期，沒有調整選股分數。

[基本面](../../fundamentals.mjs)沿用過期的記憶體快取時，來源狀態、欄位新鮮度與警告同步標記舊值。[風險名單](../../market-risk.mjs)保留既有的來源期限，[處置看板](../../surveillance-board.mjs)某個來源抓取失敗時只沿用同一天成功的紀錄，並在回應中說明。

## 第十五階段實作

[收盤判定](../../close-policy.mjs)只讀取日期、交易日曆、兩市收盤資料與發布紀錄。若兩市資料對齊到前一個排定交易日，只補缺少的正式快照。[收盤排程](../../close-scheduler.mjs)執行後再查一次正式紀錄，兩種策略都完成才記為已採集。當日失敗次數與退避時間只保存在記憶體，前兩次失敗分別等 10、20 分鐘，第三次失敗後當天停止重試。

若掃描超過 10 分鐘，下次計時器觸發會略過進行中的作業。關機時先停計時器，再由[背景工作管理](../../background-tasks.mjs)等待整輪結束，並檢查等待期間新增的寫入。這樣即使掃描還在等上游回應，寫入佇列暫時為空也不會提早釋放寫入權。

[固定期間補驗](../../verification-jobs.mjs)另有進度紀錄，每輪最多處理四檔。即使當天快照已齊，後續排程仍能推進未完成的批次。[維護摘要](../../operational-summary.mjs)只讀取狀態，查詢不會啟動掃描。

## 驗證

```sh
node --test tests/backend/background-scheduler.test.mjs tests/backend/close-scheduler.test.mjs
node --test tests/backend/verification-benchmark-cache.test.mjs tests/backend/operational-status.test.mjs
node --test tests/backend/financial-reports.test.mjs tests/backend/fundamentals-source-status.test.mjs tests/backend/institutional-margin.test.mjs
node --test tests/backend/market-evidence.test.mjs tests/backend/history-failure-propagation.test.mjs tests/backend/observation-source-provenance.test.mjs
node --test tests/backend/market-runtime.test.mjs tests/backend/fetch-timeout.test.mjs tests/backend/mis-budget.test.mjs
node --test tests/backend/broker-clients.test.mjs tests/backend/broker-stream.test.mjs tests/browser/broker-wire.test.mjs
node --test tests/backend/auth-engine.test.mjs tests/backend/auth-delayed-body-race.test.mjs tests/backend/api-require-login.test.mjs
node --test tests/backend/personal-restore-engine.test.mjs tests/backend/personal-data-portability.test.mjs tests/frontend/account-backup.test.mjs
node --test tests/backend/trade-plan-engine.test.mjs tests/backend/trade-plan-links.test.mjs tests/backend/trade-plans-portability.test.mjs tests/frontend/discipline-tax.test.mjs
node --test tests/backend/portfolio-accounting.test.mjs tests/backend/trades-v2.test.mjs tests/backend/portfolio-plan-risk.test.mjs tests/frontend/holdings-render.test.mjs
node --test tests/backend/strategy-engines.test.mjs tests/backend/technical-back-adjust.test.mjs tests/backend/overnight-engine.test.mjs tests/backend/picks-swing.test.mjs
node --test tests/backend/quote-providers.test.mjs tests/backend/mis-budget.test.mjs
node --test tests/backend/forward-verification.test.mjs tests/backend/verification-publication.test.mjs tests/backend/verification-benchmark-calendar.test.mjs
node --test tests/backend/persistence-engine.test.mjs tests/backend/atomic-write.test.mjs tests/backend/instance-lock.test.mjs tests/backend/write-confirmation.test.mjs
node --test --test-concurrency=2 tests/backend/verification-evidence-codec.test.mjs tests/backend/verification-model-version.test.mjs tests/frontend/quote-alert-core.test.mjs tests/frontend/quote-renderer.test.mjs tests/frontend/quote-merge.test.mjs tests/frontend/price-alerts.test.mjs tests/browser/faults.test.mjs
```

[全部決策](README.md) · [系統架構](../architecture.md)
