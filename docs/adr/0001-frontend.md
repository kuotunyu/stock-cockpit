# ADR 0001　原版看盤室直接載入瀏覽器資產

**已採用，回溯記錄**　／　前端交付與更新

原版看盤室由 Node.js 直接提供 HTML、CSS、JavaScript 和字型。瀏覽器負責畫面狀態、DOM 更新與 Canvas 圖表。啟動原版服務不需要先執行前端打包。

## 為什麼適合這個規模

一台主機同時提供頁面和 API。修正一個價格欄位後，可以從 [index.html](../../index.html) 的載入順序一路追到 [app.js](../../app.js) 和瀏覽器測試，不必另行同步一份編譯好的產物。代價是要自己處理載入順序、焦點、尚未送出的表單和快取版本。

最容易看出成本的操作是**一邊輸入提醒價，一邊收到報價**。重建整個畫面可能讓焦點或草稿消失。`renderLiveDataUpdate` 保護輸入狀態，`renderRows` 在可沿用時更新既有列。改用元件框架也需要定義相同的列識別、排序和輸入保留規則。

## 兩條交付路徑

| 場景 | 更新方式 | 必須保住的行為 |
| --- | --- | --- |
| 自架看盤室 | 伺服器依外殼資產內容計算版本，[Service Worker](../../sw.js) 優先取網路，失敗才回退到外殼快取 | `/api/` 不由外殼快取回答。能離線開頁不代表拿到新報價 |
| GitHub Pages | [建置腳本](../../scripts/build-pages.mjs) 按白名單組裝靜態站，重播頁框另接合成資料與虛擬時鐘 | 展示不註冊正式 Service Worker，不連正式帳號或券商 |

[外殼版本改動](https://github.com/kuotunyu/stock-cockpit/commit/e94a511aa9a8e36278b171c512d5a3abb7fc8437)解決手動同步版本的負擔。日後新增資產，要同步檢查外殼版本清單、離線快取及 Pages 白名單。

## 代價與重審條件

[千檔實測](../quote-bulk.md)中，固定排名的更新 p95 從 339.2 ms 降到 193.7 ms，分組完全反轉時卻慢了 26.9 ms。這是兩種更新方式在同一套介面的比較，沒有測量不同框架。

若全域相依已讓局部改動反覆破壞其他畫面，先依 [ADR 0005](0005-boundaries.md) 隔離一個功能。若仍需編譯期檢查或分包載入，可在行情列表試做元件版本，用同一批報價比對輸入焦點、捲動位置、原序與反轉的 p95，再決定是否擴大。

## 驗證

```sh
node --test --test-concurrency=2 tests/backend/shell-version.test.mjs tests/frontend/render-lifecycle.test.mjs tests/browser/quote-incremental.test.mjs tests/browser/pwa-lifecycle.test.mjs
```

[全部決策](README.md) · [系統架構](../architecture.md)
