# 1,000 檔行情只變一檔，需要重畫幾列？

> 本文記錄第一版增量更新。[後續實驗](quote-bulk.md)進一步量測全部改價、成交量更新與排名反轉的成本。

**在這次桌機 Chromium 測試中，盤中選股只重建變動的那一列，沿用其餘 999 列。** 從呼叫更新到第二次畫面回呼，p95 由 **379.0 ms 降到 164.4 ms**，少了 56.6%。如果所有股票都變動，就沒有可沿用的列。260 檔全變動的 p95 反而增加了 16.2 ms。

[800 筆原始樣本](benchmarks/quote-updates-7d06440.json) · [量測程式](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/scripts/profile-quote-updates.mjs) · [增量更新實作](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/app.js#L8632) · [前一輪整表渲染實驗](quote-optimization.md)

## 什麼算是同一列？

同一個股票物件可能被原地改價。即使價格相同，走勢、處置註記或使用者的到價提醒也可能改變。因此每輪仍會篩選、排序，並產生每一列的 HTML。用股票代號找回上一輪的列，再比對完整的模板輸出。

- **內容相同**就保留原節點和按鈕。只有名次變動時移動原列，必要時[恢復鍵盤焦點](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/app.js#L13103)。連順序也相同時，清單內沒有 DOM 寫入。
- **有部分變動**就批次解析新增或變動的列，先移除過期的列，再按新順序插入。一檔從第一名跌到最後一名時，排在中間的每檔股票都能留在原處。
- **整批都變動**、代號重複或缺少舊列的模板記錄時，使用[完整重畫](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/app.js#L8666)。切換帳號會清空隱藏選股頁的舊列與提醒。

這項調整只用在盤中選股的背景更新。點擊表頭排序、自選與隔日沖仍使用原本的整表渲染。用 `WeakMap` 以 DOM 節點為鍵保存舊的 HTML，列移除後可隨節點一起回收。這次沒有量測額外的記憶體用量。

## 改變每輪變動的檔數

單位為毫秒，箭頭左邊是 [`7d06440` 的 app.js](https://github.com/kuotunyu/stock-cockpit/blob/7d06440ebd9166c3800e6d40cfb1d80b41dabada/app.js)，右邊是加入增量更新的版本。「沿用列數」指新版在相鄰兩輪中仍是相同 DOM 節點的列數。原版每輪均為 0 列。

| 總檔數 | 變動檔數 | 沿用列數 | 同步 JS p95 | 到第二次回呼 p50 | 到第二次回呼 p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 260 | 0 | 260 | 18.8 → 7.8 | 82.0 → 32.9 | 86.8 → 33.9 |
| 260 | 1 | 259 | 22.3 → 8.1 | 68.4 → 33.0 | 99.0 → 34.8 |
| 260 | 26 | 234 | 17.4 → 9.3 | 69.9 → 33.2 | 83.4 → 50.8 |
| 260 | 260 | 0 | 17.0 → 21.0 | 69.9 → 78.7 | 83.2 → 99.4 |
| 1000 | 0 | 1000 | 58.6 → 19.5 | 281.5 → 65.2 | 321.9 → 66.0 |
| 1000 | 1 | 999 | 74.5 → 25.5 | 295.3 → 131.2 | 379.0 → 164.4 |
| 1000 | 100 | 900 | 68.0 → 28.3 | 291.6 → 181.5 | 360.9 → 220.2 |
| 1000 | 1000 | 0 | 60.9 → 62.9 | 297.6 → 297.3 | 344.6 → 328.0 |

量測前訂下同步 JS p95 200 ms、到第二次回呼 p95 300 ms 兩條調查門檻。所有組別的同步 JS 都低於門檻。1,000 檔變動 0、1、100 檔時，原版每組各有 16 次超過 300 ms，新版三組都降到 0 次。

**1,000 檔全變動仍超過門檻。** 原版 50 次中有 19 次超過 300 ms，新版有 17 次。兩版的中位數都在 297 ms 左右。新版在重建整表前還得比對舊列，260 檔全變動時連同步 JS p95 也從 17.0 增至 21.0 ms。每個條件只量一批，無法把全部耗時差異歸因於比對本身。

## 怎麼驗證沿用的列沒有過期？

[逐列比對測試](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/tests/frontend/quote-incremental.test.mjs)用相同資料另外完整渲染一份清單，核對順序、價格、走勢、提醒、特殊字元與無障礙名稱。[瀏覽器測試](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/tests/browser/quote-incremental.test.mjs)讓同一檔股票先升到第一名再掉到最後，檢查鍵盤焦點和未送出的到價提醒。另用[手機輪詢測試](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/tests/browser/trade-plan-review.test.mjs)確認改價後按 Escape 仍回到正確的個股按鈕。

在 WebKit 的 375px 畫面將行情文字放大到 200%，處置短註換行時，沿用舊列與重建後的高度曾相差 37.5px。[手機版股名儲存格](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/styles.css#L10307)改由完整內容決定高度後，[捲動測試](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/tests/browser/quote-scroll.test.mjs)在 Chromium 和 WebKit 的 1280、768、375px 及 100%、200% 文字下都通過。這些是瀏覽器模擬結果。

## 如何重現

使用[本文量測時的 `18d30aa`](https://github.com/kuotunyu/stock-cockpit/tree/18d30aa068dedafdea7d4ee26f357fdb633f2d55) 和完整 Git 歷史，讓 `--base` 可以讀取 `7d06440`。兩版共用桌機樣式和離線的模擬 API，基準組只在測試瀏覽器內替換 `app.js`。在獨立目錄依序執行，每行量測指令都會啟動新的 Chromium，最後一行輸出 JSON。

```sh
npm ci
npx playwright install chromium
node scripts/profile-quote-updates.mjs 260 --base
node scripts/profile-quote-updates.mjs 260
node scripts/profile-quote-updates.mjs 1000
node scripts/profile-quote-updates.mjs 1000 --base
node --test tests/backend/quote-render-profile.test.mjs
```

- Windows 11 x64、Core i7-13700、32 GiB、Node.js 24.20.0、Playwright 1.63.0、無頭 Chromium 153.0.8010.12，視窗 1280 × 1000。
- 合成資料每列都有注意標籤，依漲跌幅降冪、同漲幅依代號排序。每輪從第 `17 × 輪次` 個索引開始，每隔 37 檔循環選取，翻轉漲跌方向並更新價格與走勢末點。全部變動時整批同向、排名固定。[上一輪](quote-optimization.md)的 438.1 ms 包含大量換序，兩者無法直接比較。
- 每種變動檔數都重新載入頁面，暖機 3 次後記錄 50 次。由小到大取第 25 和第 48 筆作為 p50、p95。每次計時結束才逐檔驗證代號、排序、價格、漲跌標籤、按鈕和節點身分。[報告測試](https://github.com/kuotunyu/stock-cockpit/blob/18d30aa068dedafdea7d4ee26f357fdb633f2d55/tests/backend/quote-render-profile.test.mjs)重算表格，CI 不以機器速度決定成敗。
- 兩個時間都從呼叫 `renderLiveDataUpdate()` 起算，分別到同步函式返回及第二次 `requestAnimationFrame` 回呼。後者包含瀏覽器排程等待，無法直接代表螢幕實際呈現時間或 INP。計時不含 API 延遲，也無法從這批合成資料推算真實盤中各種變動比例出現的頻率。
