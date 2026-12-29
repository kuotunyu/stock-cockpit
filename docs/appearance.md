# 看盤外觀

預設使用石墨。點頂欄調色盤可切回原版，手機也能從「更多 → 外觀與手機」選擇。切換時保留選股、頁籤、K 線查價位置和表單內容。已經開著的其他分頁會在重新載入時套用偏好。

| 畫面元素 | 石墨的設計 |
| --- | --- |
| 現價、漲跌、量價 | 使用本機 IBM Plex Mono 和等寬數字。台股維持紅漲綠跌，平盤灰白。漲跌幅帶方向符號，漲跌停有獨立底色。 |
| 圖表 | 均線與圖例共用藍、黃兩色。K 棒保留空心與實心的方向提示，實體小於 4 像素時改畫實心。 |
| 導覽與操作 | 琥珀色標示目前頁面、已選篩選和主要動作。選取列另有左線，鍵盤焦點有外框。 |
| 異常與提醒 | 保留舊報價、備援、缺價和斷線文字。來源與更新時間可換行，點時間可檢查行情連線。 |
| 中文與留白 | 使用裝置的繁中字型，內文、附註和小標籤分級。間距以 4 像素為單位，輸入欄、小型元件、外殼採 6、8、12 像素圓角。 |

## 自選股工作區

石墨預設開啟精簡列表。按「精簡」展開完整價量，再按「完整」回到精簡列表。要回到原本的 K 棒、欄位和摘要，按頂欄調色盤切回原版。庫存損益沿用帳本版面。

| 想做的事 | 操作與判讀 |
| --- | --- |
| 先找異常 | 看「報價待查」，核對缺價、過期或本輪未確認等提示。切到「接近提醒」可以查目標價、距離和提醒中心。 |
| 確認清單漲跌 | 展開「可比」。分子是目前顯示且有可用成交價與漲跌幅的檔數，分母是篩選後顯示的檔數。漲、平、跌與等權平均排除報價警示、參考價、備援、選股訊號及收盤快照。零檔可比時不顯示平均。篩選按鈕的數字沿用整份已載入清單的條件計數。 |
| 看最近怎麼走 | 小圖依各檔價格範圍縮放，可能包含昨收、開盤和後續跨來源的變價。若股票最早來自隔日沖訊號，起點可能是由漲跌幅推算的昨收。橫軸是觀測順序，點距不代表時間長短。紅綠對應當日漲跌，明確收盤以灰線顯示。待查、資料不足或末點與現價不合時顯示「—」。 |
| 比較成交量 | 手機精簡列表將股名、走勢、現價並排，點股票可看明細。切到完整列表可直接對照高低、單量與總量、週轉率與量比。桌機精簡版保留價量，中央工作區太窄時先收起小圖。 |

[手機預覽](assets/screen-mobile.png) · [桌面預覽](assets/screen-watchlist.png) · [首屏量測與互動測試](../tests/browser/watch-scan.test.mjs)

使用 390 × 844 的模擬視窗、五個底部頁籤及八檔四字合成股名，Chromium 和 WebKit 首屏均可完整看到 7 檔一般報價，完整列表與原版均為 3 檔。加上接近提醒、舊報價與本輪變價三種提示後為 6 檔。測試以列的上下緣都能點到為準。長名稱、處置註記、字級和裝置字型會改變結果。

## 維護方式

- [styles.css](../styles.css) 提供原版樣式與共用排版。[appearance.css](../appearance.css) 先定義兩版共用的切換控制，再用 `:root[data-theme="graphite"]` 限定新版色票及元件。新增樣式時分清文字色、圖形色和漲跌停底色。
- [appearance.js](../appearance.js) 在載入樣式前讀取同一瀏覽器的 `stock1.theme.v1`。只有 `classic` 啟用原版。讀取失敗或值未知就用石墨，寫入失敗時提示本頁有效。偏好由同一網站的瀏覽器使用者共用，不送至伺服器。
- 自選列表偏好另存於 `stock1.watchDensity.v1`，只有 `detailed` 開啟完整價量。切換時只更新外觀與按鈕，保留排序、篩選與管理選取。原版不套用密度設定。Market Replay 的兩種偏好都只在本頁有效。
- 切換時同步狀態列和按鈕，再由 [app.js](../app.js) 排程重畫圖表。`chartPalette()` 每次繪圖讀一次樣式，保留原版各畫布原有的色碼。行情與提醒判定沿用同一套程式。
- [Market Replay 建置](../scripts/build-pages.mjs) 在外觀腳本加上 `data-preview`。展示重新整理後回到石墨，不存取站台外觀偏好。正式站的 [離線外殼](../sw.js) 同時快取外觀腳本與樣式。

## 驗證

```sh
node --test tests/frontend/watch-trend.test.mjs
node --test --test-concurrency=1 tests/browser/watch-scan.test.mjs tests/browser/watch-workspace.test.mjs
node --test tests/frontend/color-tokens.test.mjs tests/frontend/chart-theme.test.mjs
node --test --test-concurrency=1 tests/browser/appearance.test.mjs tests/browser/mobile-shell.test.mjs tests/browser/review-layout.test.mjs tests/browser/pwa-lifecycle.test.mjs tests/browser/market-replay.test.mjs
```

色票測試逐組檢查常用文字與底色的對比。瀏覽器測試涵蓋窄螢幕、放大字級、鍵盤、提醒草稿、偏好無法儲存、離線重開與重播隔離。安裝 WebKit 後，可設定 `STOCK1_QUOTE_WEBKIT=1` 驗證外觀和重播的 WebKit 路徑。
