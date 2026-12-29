# Stock Cockpit｜盤勢雷達

[![CI](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml/badge.svg)](https://github.com/kuotunyu/stock-cockpit/actions/workflows/ci.yml)
[![Reliability](https://github.com/kuotunyu/stock-cockpit/actions/workflows/reliability.yml/badge.svg)](https://github.com/kuotunyu/stock-cockpit/actions/workflows/reliability.yml)
[![MIT](https://img.shields.io/badge/License-MIT-526176)](LICENSE)

我為自己和朋友做的台股看盤工具。盤中看 K 線、追蹤逐筆成交，盤後驗證選股結果。

**Contributors**　[kuotunyu](https://github.com/kuotunyu/stock-cockpit/commit/e77ec65a011bfee7d338b0c096128a8b86c267fb) 主導開發與維護 · [Codex](https://github.com/kuotunyu/stock-cockpit/commit/2be92d4861b45fbc4b3329f94344a9b11176a0fa) 協助截圖驗收自動化 · [Claude](https://github.com/kuotunyu/stock-cockpit/commit/38148d3791507b3db1d126535cd48d8b8a05279c) 協助拆分日期模組

**[直接操作原版看盤室](https://kuotunyu.github.io/stock-cockpit/replay/)** · [千檔實驗室](https://kuotunyu.github.io/stock-cockpit/lab.html) · [選股重播](https://kuotunyu.github.io/stock-cockpit/#replay) · [30 秒影片](https://kuotunyu.github.io/stock-cockpit/#video) · [本機啟動](#快速開始)

試試 [金融資料故障實驗室](https://kuotunyu.github.io/stock-cockpit/replay/faults.html#late)，把逐筆延遲從 31 秒調回 30 秒，對照兩次提醒的差別。[判定邏輯與測試](docs/fault-injection.md)

免登入體驗 [Market Replay](docs/market-replay.md)。選「斷線重連」，看台積電跳過提醒價後，為什麼要等下一次穿越才響。全程使用合成行情。

<picture>
  <source media="(max-width: 580px)" srcset="docs/assets/mobile-chart.png">
  <img src="docs/assets/overview.png" width="100%" alt="技術分析工作區，主圖同步顯示日 K、均線和成交量，個股明細另列最新報價與提醒">
</picture>

*畫面使用 2026 年 12 月 28 日的合成行情。最後一根完整日 K 收在 1,190 元，右側盤中快照為 1,210 元。手機可橫滑逐根查價。*

預設為「石墨」外觀。點頂欄的調色盤即可切回「原版」，也能從「更多 → 外觀與手機」選擇。切換會保留正在輸入的提醒價格。

在技術分析頁按「比較」，再用左右鍵或手指滑到另一根 K 棒，即可對照兩個日期的收盤價。放大後能鎖定十字游標，逐根看價量與 MACD。[桌面兩點比較](docs/assets/screen-technical.png) · [手機放大圖](docs/assets/mobile-zoom.png) · [讀圖方式](docs/appearance.md#技術分析工作區)

在「盤中選股」展開「看排行」，比較觀察池內的漲跌分布與產業強弱，點排行就能查個股。手機從「更多」進入。[桌面總覽](docs/assets/screen-pulse.png) · [手機排行](docs/assets/mobile-pulse.png) · [統計口徑](docs/appearance.md#盤中選股)

隔日沖可對照三組訊號的入選條件和風險。策略雷達可按淨盈虧比比較計畫，點一列就能查看入選理由。[手機隔日沖](docs/assets/mobile-overview.png) · [桌面策略雷達](docs/assets/screen-strategy.png) · [手機計畫比較](docs/assets/mobile-strategy.png)

「自選股 → 庫存損益」能切換市值與成本配置，並查看全帳本的買賣費稅。以下畫面使用合成交易，線上重播的帳本從空白開始。[桌面配置](docs/assets/screen-portfolio.png) · [手機配置](docs/assets/mobile-portfolio.png) · [交易帳本](docs/assets/mobile-ledger.png) · [計算說明](docs/appearance.md#持股配置與交易帳本)

**兩個可重現的效能實驗**　以下時間取第 95 百分位（p95），反映較慢的那批操作。

- [1,000 檔同時改價](#一千檔同時改價)　排名固定時，畫面更新 p95 從 **339.2 降至 193.7 ms**。排名反轉時，結果反而慢了 26.9 ms。
- [自選股儲存](#只改一檔自選股)　背景同時寫入時，壓縮已完成的驗證紀錄讓儲存 p95 從 **2,124.0 降至 107.4 ms**。

[報價與提醒](#行情時效) · [選股驗證](#一次選股的兩份清單) · [故障復盤](docs/postmortems.md) · [效能實驗](#工程設計) · [離線重現](#離線重現) · [架構決策](docs/adr/README.md) · [架構圖](docs/architecture.md#系統架構) · [部署與維護](docs/operations.md)

## 行情時效

**同一檔股票，為什麼有兩個價格？** 中間的模擬成交已到 1,215 元，下方快照仍是 1,210 元。分開顯示，避免把新成交價和舊快照的高低點拼在一起。點圖可看原尺寸。

<p align="center">
  <a href="docs/assets/screen-mobile.png"><img src="docs/assets/screen-mobile.png" width="31%" alt="自選股，依漲跌、變價與報價狀態篩選"></a>
  <a href="docs/assets/mobile-stream.png"><img src="docs/assets/mobile-stream.png" width="31%" alt="富邦逐筆成交 1,215 元，與稍早的 1,210 元快照分開顯示"></a>
  <a href="docs/assets/mobile-alerts.png"><img src="docs/assets/mobile-alerts.png" width="31%" alt="提醒中心列出每檔上次有效判定時間、來源、判定時價齡和需留意的提醒"></a>
</p>

在[自選股工作區](docs/assets/screen-watchlist.png)，點「可比」查看漲跌統計的取樣範圍。想看單量和總量，點「精簡」切成完整價量。[兩種列表的差異](docs/appearance.md#自選股工作區)

點一檔股票打開[個股明細](docs/assets/mobile-detail.png)，看現價離今日高點還有多遠，再對照開盤價和前五日均價。點開量價比較可查日 K 截止日期與[計算方式](docs/appearance.md#個股明細)。

- **官方行情**　盤中前景約每 10 秒查詢完整清單，最多 25 檔優先重查。背景只查待觸發提醒，最快每 30 秒一次。
- **富邦快照**　手動重新整理列表、個股明細和持股估值。
- **富邦逐筆**　個股明細可訂閱單檔，自選頁可同時監看最多 8 檔。每檔獨立判斷提醒，切至背景即停止。

點頂欄的時間可查看查詢耗時。盤中個股明細會標出 MIS 成交、參考價或 Yahoo 備援，並顯示報價距今多久。[公開來源實測與備援等待實驗](docs/quote-latency.md#公開行情取樣)說明如何區分回應速度與價格新鮮度。缺價時保留原時間並標示缺價，盤中超過兩分鐘會標示舊報價。

### 斷線後的第一筆，算穿越嗎？

假設目標價是 100 元。重新連線後收到 101 元，「漲到」可以觸發，「向上穿越」還得等到兩筆連續的有效成交。圖中要等到 **10:00:07**，才有足夠證據。

![向上穿越的四筆成交。斷線前 99 元，重連後 101 元重新取樣，再從 99 元升到 101 元才觸發提醒。](docs/assets/alert-crossing.svg)

「更多 → 提醒中心」的[監看狀態](docs/alert-monitoring.md)列出每檔上次有效判定時間、判定時價齡與可能漏報的時段。點「需留意」可查看查詢失敗、資料過舊或手動快照等原因。監看狀態只保留在本分頁。

每條提醒保留最近 10 次觸發的時間、成交價與來源。參考價、收盤價和 Yahoo 備援不觸發提醒。斷線期間不補播，輪詢間短暫穿越也可能漏掉。

<details>
<summary>開啟富邦逐筆與查看驗收範圍</summary>

登入後到「更多 → 富邦 API 教學與設定」，完成個人設定並測試連線。切到「券商資料」，等快照更新後，在個股明細按「開啟串流」，或在自選股頁按「開啟自選串流」。展開「本次連線量測」可下載匿名摘要。

後端透過 WebSocket 訂閱富邦成交，瀏覽器以同源 EventSource 接收。測試使用模擬 SDK，涵蓋訂閱、斷線重取樣與登出關閉。真實券商帳號授權和盤中延遲仍待驗收。

[盤中取樣與訂閱限制](docs/quote-latency.md) · [成交過濾](broker-stream.mjs) · [串流整合測試](tests/browser/broker-wire.test.mjs) · [提醒測試](tests/browser/broker-stream.test.mjs)

</details>

[完整介面圖集](docs/architecture.md#介面圖集) · [行情時間與價格來源](docs/architecture.md#盤中報價的時間) · [盤中延遲實測](docs/quote-latency.md) · [第 101 檔慢了，台積電要等多久？](docs/quote-incremental.md)

## 一次選股的兩份清單

週五收盤後，策略選出 2330，計畫進場價 100 元。上游資料補齊後重算，進場價變成 200 元，還多選了 1101。**週一的成績單應該追蹤哪一份？**

[交換 A 與 B 的發布順序](https://kuotunyu.github.io/stock-cockpit/#replay)，看看哪些股票留在成績單。下表是先送 A、再送 B、最後重送 A 的合成案例。

| 收到的清單 | 系統動作 | 成績單追蹤 |
| --- | --- | --- |
| A　2330，100 元 | 首次正式發布，保存訊號 ID | 2330，100 元 |
| B　2330，200 元，另加 1101 | 另存更正供日後查核 | 2330，100 元 |
| A　重送最初的內容 | 沿用原紀錄，避免重複計算 | 2330，100 元 |

同一交易日、同一策略版本，以首次符合範圍與品質條件的完整清單為準。資料齊全但選出零檔，仍算成功採集。來源全數失敗時只留下暫定結果。

[逐步核對展示與後端](tests/backend/demo-replay.test.mjs) · [發布測試](tests/backend/verification-publication.test.mjs#L21-L33) · [隔日沖總覽](docs/assets/screen-overnight.png)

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

前端用原生 JavaScript 與 Canvas，支援桌機、手機和 PWA。後端用 Node.js 原生 HTTP，部署在一台主機，由單一程序負責寫入 JSON。

**[架構決策紀錄](docs/adr/README.md)**　[儲存後斷線，能再按一次嗎？](docs/adr/0003-write-outcomes.md) · [什麼時候值得改用 SQLite？](docs/adr/0002-storage.md) · [大型程式從哪裡拆？](docs/adr/0005-boundaries.md)

### Engineering Postmortems｜工程故障復盤

10:00 成交 100 元。45 秒後，舊版 API 卻回傳了 09:40 的 95 元。**第二次請求成功了，報價時間卻倒退了 20 分鐘。**

[備援行情倒退](docs/postmortems.md#fallback) · [跳空未進場卻記成 0%](docs/postmortems.md#gap) · [凌晨才失敗的測試](docs/postmortems.md#midnight) · [自選股儲存延遲](docs/postmortems.md#save)

有完整 Git 歷史和測試依賴時，執行 `node scripts/replay-postmortems.mjs` 就能[重現前三組舊版失敗與修正結果](docs/postmortems.md#reproduce)。

### 一千檔同時改價

全部股票都換了名次，仍有 **889 列可以留在原地**。當第一組移到最後，其餘八組的相對順序不變。程式用[最長遞增子序列](quote-renderer.js#L42)找出這些列，只搬動剩下 111 列。

[![一千檔更新 p95。排名固定從 339.2 降到 193.7 毫秒，輪換從 306.1 降到 212.0 毫秒，反轉從 295.8 增至 322.7 毫秒。](docs/assets/rank-flow.svg)](https://kuotunyu.github.io/stock-cockpit/lab.html)

每條線代表一組同漲跌幅的股票。下方數字比較重建整列與原地更新的 p95 耗時，單位為毫秒。排名反轉時要搬動 875 列，這次量到的結果反而慢了 26.9 毫秒。

**[在你的瀏覽器跑一次](https://kuotunyu.github.io/stock-cockpit/lab.html)** · [完整報告與反轉複測](docs/quote-bulk.md) · [1,700 筆原始樣本](docs/benchmarks/quote-bulk-18d30aa.json) · [逐列驗證](tests/frontend/quote-bulk.test.mjs)

<details>
<summary>查看實驗室畫面、量測方法與前三輪實驗</summary>

<a href="https://kuotunyu.github.io/stock-cockpit/lab.html">
  <picture>
    <source media="(max-width: 580px)" srcset="docs/assets/quote-lab-mobile.png">
    <img src="docs/assets/quote-lab.png" alt="行情更新實驗室的排名輪換情境，可切換 260 檔或 1,000 檔並在本機重播">
  </picture>
</a>

桌機報告在 Chromium 測完整選股頁，每組 50 次，p95 取由快到慢第 48 筆。實驗室用精簡清單各測 3 次，取中位數。兩者都不含網路延遲。

前三輪實驗記錄了[延後整列繪製的列高問題](docs/quote-render.md)、[保留畫面外走勢圖的取捨](docs/quote-optimization.md)，以及[只改一檔時如何沿用其餘 999 列](docs/quote-updates.md)。

</details>

### 只改一檔自選股

自選股和歷史驗證證據存在同一個主檔。每次儲存都要等前面的寫入完成，再複製、序列化並寫回整份資料。幾週前的選股紀錄也會影響今天按下儲存後要等多久。

| 20 個完成日的合成資料 | 原始格式 | 無損壓縮後 |
| --- | ---: | ---: |
| 主檔大小 | 95.35 MiB | **4.64 MiB** |
| 背景同時寫入時，儲存自選股的 p95 | 2,124.0 ms | **107.4 ms** |

兩組使用相同程式與資料。樣本刻意重複，計時不含首次壓縮，實際效果取決於資料內容與硬體。

[儲存實驗與原始樣本](docs/performance.md) · [寫入耗時分解](docs/save-cost.md) · [證據壓縮實作](verification-evidence.mjs)

<details>
<summary>寫檔失敗、斷線與重複送出如何處理</summary>

| 可能發生的狀況 | 如何處理 | 可重現的測試 |
| --- | --- | --- |
| 帳本已存好，但瀏覽器斷線 | 先讀回核對。重送同一筆舊版本會收到 `409`，避免重複記帳 | [遺失回應](tests/backend/write-confirmation.test.mjs) |
| 清空手續費時斷線，另一分頁剛好新增交易 | 除了版本號，還要核對原交易的費用來源已改回估算。手填 0 元仍是有效金額 | [跨分頁編輯](tests/frontend/write-outcome.test.mjs) |
| 寫檔途中失敗 | 寫入佇列丟棄草稿，讀者只看得到上一個成功版本 | [寫入失敗與復原](tests/backend/api-persistence-rollback.test.mjs) |
| 預覽備份後，另一分頁改了資料 | 比對個人與共享備註版本，拒絕過期的復原請求。寫入失敗時保留原資料 | [還原衝突與故障測試](tests/backend/personal-restore-engine.test.mjs) |
| PWA 更新到一半斷線 | 保留可用的舊版介面。行情 API 不從離線快取讀取 | [Chromium 離線重開](tests/browser/pwa-lifecycle.test.mjs) |

[系統架構與交易時序](docs/architecture.md) · [選股與帳本規則](docs/architecture.md#策略驗證與選股引擎) · [驗證模型與證據保存](docs/verification.md)

</details>

## 離線重現

下載或 clone 專案後，用 Node.js 24 在根目錄執行。以下測試用臨時目錄、合成資料和已提交的樣本，免裝 npm 套件，也不需要券商帳號。

```sh
# 交換發布順序，逐步比對展示與後端的處理結果
node --test tests/backend/demo-replay.test.mjs

# 模擬收盤掃描跨過下一輪排程，確認只跑一次，關機時等到後續寫入完成
node --test tests/backend/background-scheduler.test.mjs tests/backend/close-scheduler.test.mjs

# 模擬上市與上櫃報表日期不一致、基本面快取過期及處置看板跨日
node --test tests/backend/financial-reports.test.mjs tests/backend/fundamentals-source-status.test.mjs

# 驗證跨年休市表、撤回公告，以及官方確認空月與查詢失敗的差別
node --test tests/backend/market-evidence.test.mjs

# 模擬 20 個並行基本面查詢，核對來源載入次數與過期資料標示
node --test tests/backend/market-runtime.test.mjs

# 讓舊券商登入最後才完成，確認新連線仍能使用
node --test tests/backend/broker-clients.test.mjs

# 模擬排隊期間登出、管理員降權與密碼重設
node --test tests/backend/auth-engine.test.mjs tests/backend/auth-delayed-body-race.test.mjs

# 在臨時目錄模擬還原點寫入後失去寫入權，核對記憶體與磁碟內容
node --test tests/backend/personal-restore-engine.test.mjs

# 重現部分成交、移動停損、成交更正和備份還原
node --test tests/backend/trade-plan-engine.test.mjs

# 用兩筆買進、一次部分賣出，核對庫存成本、已實現損益與交割款
node --test tests/backend/portfolio-accounting.test.mjs

# 檢查除權息還原、指標暖機、候選池和同分排序
node --test tests/backend/strategy-engines.test.mjs

# 離線重現行情亂序、跨日缺價和多人共用查詢額度
node --test tests/backend/quote-providers.test.mjs tests/backend/mis-budget.test.mjs

# 模擬寫入失敗，確認下一筆成功寫入不會帶入失敗的草稿
node --test tests/backend/api-persistence-rollback.test.mjs

# 由既有樣本重算報告與實驗室的數字
node --test tests/backend/verification-report.test.mjs tests/backend/quote-bulk-profile.test.mjs tests/backend/lab-results.test.mjs
```

<details>
<summary>驗證發布條件、樣本成熟時間與五組合成案例</summary>

```sh
node --test tests/backend/forward-verification.test.mjs
node --test tests/backend/verification-policy.test.mjs
node --test tests/backend/verification-publication.test.mjs
node --test tests/backend/verification-population.test.mjs
node --test tests/backend/verification-review-template.test.mjs
```

執行 `node tests/helpers/verification-review-fixtures.mjs` 會輸出五個獨立案例的 JSON。可以先找 `immature`，對照 `observedSessions` 為 5、`cohort.matureCount` 為 0。再看 `complete-zero`，採集完整但沒有報酬樣本，平均報酬保留為 `null`。

</details>

## 快速開始

[![Node.js 22 / 24](https://img.shields.io/badge/Node.js-22%20%7C%2024-34775B)](package.json)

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

要連線檢查官方來源和 Yahoo 的欄位，可另跑 `npm run test:live`。請一併查看失敗和跳過的項目。[CI](.github/workflows/ci.yml) 在主分支推送、標籤與 PR 時檢查離線套件，[Reliability](.github/workflows/reliability.yml) 每日另跑日期測試與上游檢查。詳細命令、隔離規則與覆蓋率限制見[測試指南](tests/README.md)。

</details>

<details>
<summary>API 規格與登入權限</summary>

預設本機模式可免登入查看公開行情、訊號與技術分析。讀取個人資料或修改個人與共享資料都需要登入。啟用 `REQUIRE_LOGIN=on` 時，只有下表特別標示的端點仍可免登入。

| 模組分類 | 主要 API 端點 | 功能說明 |
|---|---|---|
| **服務健康** | `GET /api/health`、`GET /api/app-version`、`GET /api/sources`、`GET /api/operational-status` | 啟動就緒、[背景工作與主檔保存](docs/operations.md#背景工作與主檔保存)、版本比對、行情來源及正式採集與待補摘要 |
| **身分驗證** | `/api/auth/*`、`/api/admin/users` | 管理者帳號登入、Session 管理與權限控制 |
| **行情與大盤** | `/api/symbols`、`/api/quotes`、`/api/markets`、`/api/market-session`、`/api/market/breadth` | 搜尋、報價、市場時段、大盤位階、漲跌家數與事件；期指日盤顯示基差，夜盤另標與現貨收盤之差 |
| **個股資料** | `/api/institutional`、`/api/margin`、`/api/company`、`/api/fundamentals`、`/api/technical-analysis` | 法人、融資融券、公司概況、基本面與 K 線分析 |
| **選股引擎** | `/api/overnight*`、`/api/swing*` | 隔日沖、波段選股訊號與每日歷史前向驗證成績單 |
| **注意處置** | `/api/surveillance-board` | 官方注意股票、處置股票與全額交割看板 |
| **個人資料** | `/api/watchlists`、`/api/alerts`、`/api/trades`、`/api/trade-plans`、`/api/personal-data/*` | 自選股、到價提醒、交易帳本、個人交易計畫、個人備份匯出與預覽／確認復原 |
| **券商與備註** | `/api/broker/settings`、`/api/broker/test`、`/api/broker/stream`、`/api/notes`、`/api/notes/recent` | 登入後管理券商行情設定或新增共享備註；近期共享備註可公開讀取 |

下表由 [路由表產生器](scripts/api-routes.mjs) 產生，[測試](tests/backend/api-routes.test.mjs) 核對內容。方法不符回傳 `405`，未登入回傳 `401`，管理權限不足回傳 `403`。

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
