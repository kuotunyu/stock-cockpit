# 1,000 檔行情更新，為什麼保留畫面外的走勢圖？

> 後續的[增量更新實驗](quote-updates.md)另測只有部分股票變動時，可以沿用多少列。本文保留整批重畫時的結果。

**這版把 1,000 檔更新的 p95 從 617.5 ms 降到 438.1 ms，排序從 663.6 ms 降到 435.7 ms。** 桌機 Chromium 這輪合成測試分別少等了 29.1% 和 34.3%。保留全部列和小走勢圖，兩個引擎在快速捲動的取樣位置都能找到報價和走勢圖。

[400 筆樣本和 24 次追蹤](benchmarks/quote-optimization-9d7c8f1.json) · [量測程式](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/scripts/profile-quotes.mjs) · [捲動測試](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/tests/browser/quote-scroll.test.mjs) · [前一輪實驗](quote-render.md)

## 最快的版本有什麼代價？

先看同一個情境。畫面停在清單中段，下一次輪詢只改了價格，股票順序沒變。更新後還能在原來的位置看到同一檔嗎？

- **延後整列**在[第一輪實驗](quote-render.md)只花了 151.3 ms 更新 1,000 檔。但 94px 是最低列高。這批附注意標籤的資料實際每列約 125px，試跑時整張表初始高度約 95,603px，完整排版約 125,172px。每次換掉 DOM，瀏覽器就得重新估計未顯示列的高度。
- **只延後 SVG**保住了列高。快速捲動時，WebKit 在 520 個取樣點中有 465 次回報中央列的圖形尚未就緒。這是瀏覽器的可見性檢查，無法直接推算使用者看見幾張空白畫面。
- **保留 SVG，調整繪製順序**是本次採用的方案。在[盤中選股的樣式](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/styles.css#L2435)裡，把圖層順序限制在清單內，讓各列的 SVG 排在一般內容之後繪製。它們仍參與排版。手機沿用原來的雙行報價，走勢圖在明細查看。

另外，[行情列模板](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/app.js#L8521)直接輸出表格角色、個股按鈕與自選編輯控制項。以前每次更新都走訪即將丟掉的列，插入新內容後又逐列搬動節點。現在只需[同步表頭](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/app.js#L8660)，空清單也能正確宣告排序方向。

## 完整結果

使用隔離頁面，從清單頂端更新所有報價，再切換漲跌幅排序。時間單位為毫秒。同步 JS 量到函式回傳，總耗時量到第二次 `requestAnimationFrame` 回呼，包含 JS 和瀏覽器等待時間。此指標無法得知螢幕實際呈現時間，也不能代替 INP。

| 檔數 | 版本 | 操作 | JS p95 | 總耗時 p50 | 總耗時 p95 | 超過 300 ms | Layout | Layerize |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 260 | 原版 | 更新 | 33.6 | 115.4 | 149.9 | 0 / 50 | 34.0 | 15.6 |
| 260 | 新版 | 更新 | 30.3 | 97.1 | 115.9 | 0 / 50 | 32.5 | 3.0 |
| 260 | 原版 | 排序 | 35.3 | 114.9 | 148.1 | 0 / 50 | 36.0 | 15.6 |
| 260 | 新版 | 排序 | 29.6 | 96.3 | 151.2 | 0 / 50 | 40.8 | 5.3 |
| 1000 | 原版 | 更新 | 98.6 | 531.7 | 617.5 | 50 / 50 | 126.4 | 226.8 |
| 1000 | 新版 | 更新 | 89.2 | 335.0 | 438.1 | 39 / 50 | 129.3 | 31.6 |
| 1000 | 原版 | 排序 | 101.7 | 535.1 | 663.6 | 50 / 50 | 129.1 | 220.7 |
| 1000 | 新版 | 排序 | 83.2 | 339.4 | 435.7 | 41 / 50 | 127.8 | 32.5 |

最後兩欄是另外三次 Chromium 主執行緒追蹤的中位數，只統計 JS 回傳至第二次回呼之間的排版與圖層劃分事件。1,000 檔更新時，圖層劃分從 226.8 降到 31.6 ms，排版仍要約 129 ms。兩個版本同時有 JS 和 CSS 差異，這組數字只能衡量整體改動。

**仍有兩個限制。** 1,000 檔的兩項 p95 仍高過 300 ms 的調查門檻。260 檔排序中位數縮短，p95 卻增加了 3.1 ms。每個條件只量一批，無法據此推論所有機器或所有規模都變快。

## 把捲動也列入驗收

在 1,000 檔桌機清單，每次畫面回呼捲 480px，到底再回頂部，每個條件各取 520 次。檢查面板中線上的報價、代號順序與 SVG 可見性。兩個引擎在新版都沒有漏掉取樣點。把第一次觀察整理成[獨立測試](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/scripts/profile-quote-scroll.mjs)後再跑一次，以下是兩輪的回呼間隔 p95。

| 瀏覽器引擎 | 第一次，原版 → 新版 | 複測，原版 → 新版 |
| --- | ---: | ---: |
| Chromium 153 | 33.4 → 16.8 ms | 16.8 → 16.8 ms |
| WebKit 26.6 | 34 → 50 ms | 32 → 37 ms |

**WebKit 的高速捲動在兩輪都比較慢。** Chromium 的改善幅度也沒有穩定重現。這是程式驅動的快速捲動，沒有測量手機實機觸控延遲。

WebKit 原版在中段更新時會捲回最上方。新版[保存盤中選股背景更新前的捲動位置](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/app.js#L13113)，桌機保存面板，窄版保存整頁。第 501 列原序更新後，兩個引擎的垂直位移均為 0px。股票換序時保留按鈕焦點所屬的代號，不保證該股仍排在原位。

[瀏覽器回歸測試](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/tests/browser/quote-scroll.test.mjs)用較短的 80 列，涵蓋 1280、768、375px 及行情文字 100%／200%。測試長股名、處置短註、收盤標記、快速捲動、畫面外更新走勢、列高與焦點。[模板測試](../tests/frontend/quote-row-markup.test.mjs)另驗隔日沖、自選編輯、到價提醒和特殊字元。

## 如何重現

準備兩份獨立目錄，分別使用[原版 `9d7c8f1`](https://github.com/kuotunyu/stock-cockpit/tree/9d7c8f1c18646ad66a61b0b3ee78cf756a3e848e) 與[當時的新版 `7d06440`](https://github.com/kuotunyu/stock-cockpit/tree/7d06440ebd9166c3800e6d40cfb1d80b41dabada)。在兩份目錄各自執行 `npm ci`、`npx playwright install chromium`。按下列順序逐行執行，各程序最後一行為 JSON。

```sh
# 原版
node scripts/profile-quotes.mjs 260
node scripts/profile-quotes.mjs 1000

# 新版
node scripts/profile-quotes.mjs 1000
node scripts/profile-quotes.mjs 260
node --test tests/backend/quote-render-profile.test.mjs
node --test tests/browser/quote-scroll.test.mjs
```

本機加驗 WebKit 可先安裝 `npx playwright install webkit`，再以 `STOCK1_QUOTE_WEBKIT=1` 環境變數執行最後一項測試。完整量測不加 `--defer`，該旗標只供探索整列延後。

要單獨複測連續捲動，在新版目錄執行以下指令。`--base` 從本機 Git 歷史取出 `9d7c8f1` 的 JS 與 CSS，只在該次測試頁套用。需有該提交的完整內容。

```sh
node scripts/profile-quote-scroll.mjs --webkit
node scripts/profile-quote-scroll.mjs --webkit --base
node scripts/profile-quote-scroll.mjs
node scripts/profile-quote-scroll.mjs --base
```

- Windows 11 x64、Core i7-13700、32 GiB、Node.js 24.20.0、Playwright 1.63.0、無頭 Chromium 153.0.8010.12，視窗 1280 × 1000。每組暖機 3 輪，取 50 輪更新與排序的第 25 和 48 筆。排序前會變更價格與漲跌幅，驗全表順序、同漲幅時的代號順序、表頭狀態及提醒草稿。
- 原版基準在探索前量取，候選方案經過試跑才決定。新版樣本只含最後選定的實作。不同輪次有波動，前一篇的原版數字沒有混入本次比較。
- 上述檔數指合成資料篩選後的 DOM 列數。這批資料都帶注意標籤，成交量都大於 5,000。量測排除登入、網路和資料生成，沒有測試同時向上游取得 1,000 檔即時行情的能力。
