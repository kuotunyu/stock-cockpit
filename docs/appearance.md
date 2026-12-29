# 看盤外觀

預設使用石墨。點頂欄調色盤可切回原版，手機也能從「更多 → 外觀與手機」選擇。切換時保留選股、頁籤、K 線查價位置和表單內容。已經開著的其他分頁會在重新載入時套用偏好。

| 畫面元素 | 石墨的設計 |
| --- | --- |
| 現價、漲跌、量價 | 使用本機 IBM Plex Mono 和等寬數字。台股維持紅漲綠跌，平盤灰白。漲跌幅帶方向符號，漲跌停有獨立底色。 |
| 圖表 | 均線與圖例共用藍、黃兩色。K 棒保留空心與實心的方向提示，實體小於 4 像素時改畫實心。 |
| 導覽與操作 | 琥珀色標示目前頁面、已選篩選和主要動作。選取列另有左線，鍵盤焦點有外框。 |
| 異常與提醒 | 保留舊報價、備援、缺價和斷線文字。來源與更新時間可換行，點時間可檢查行情連線。 |
| 中文與留白 | 使用裝置的繁中字型，內文、附註和小標籤分級。間距以 4 像素為單位，輸入欄、小型元件、外殼採 6、8、12 像素圓角。 |

## 維護方式

- [styles.css](../styles.css) 提供原版樣式與共用排版。[appearance.css](../appearance.css) 先定義兩版共用的切換控制，再用 `:root[data-theme="graphite"]` 限定新版色票及元件。新增樣式時分清文字色、圖形色和漲跌停底色。
- [appearance.js](../appearance.js) 在載入樣式前讀取同一瀏覽器的 `stock1.theme.v1`。只有 `classic` 啟用原版。讀取失敗或值未知就用石墨，寫入失敗時提示本頁有效。偏好由同一網站的瀏覽器使用者共用，不送至伺服器。
- 切換時同步狀態列和按鈕，再由 [app.js](../app.js) 排程重畫圖表。`chartPalette()` 每次繪圖讀一次樣式，保留原版各畫布原有的色碼。行情與提醒判定沿用同一套程式。
- [Market Replay 建置](../scripts/build-pages.mjs) 在外觀腳本加上 `data-preview`。展示重新整理後回到石墨，不存取站台外觀偏好。正式站的 [離線外殼](../sw.js) 同時快取外觀腳本與樣式。

## 驗證

```sh
node --test tests/frontend/color-tokens.test.mjs tests/frontend/chart-theme.test.mjs
node --test --test-concurrency=1 tests/browser/appearance.test.mjs tests/browser/mobile-shell.test.mjs tests/browser/review-layout.test.mjs tests/browser/pwa-lifecycle.test.mjs tests/browser/market-replay.test.mjs
```

色票測試逐組檢查常用文字與底色的對比。瀏覽器測試涵蓋窄螢幕、放大字級、鍵盤、提醒草稿、偏好無法儲存、離線重開與重播隔離。安裝 WebKit 後，可設定 `STOCK1_QUOTE_WEBKIT=1` 驗證外觀和重播的 WebKit 路徑。
