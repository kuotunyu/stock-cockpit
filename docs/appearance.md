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

## 個股明細

點股票後，桌面右側會顯示明細，手機從下方展開。石墨版可點雙箭頭或拖曳標題列調整高度。星號用來切換自選狀態。價量下方可以直接看 K 線、設提醒或建立交易計畫。切回原版會恢復原來的版面和圖示。

- **日內區間**　由左至右是當日低點到高點，圓點標出快照價，短線標出開盤價。「距高」是高點減去快照價。逐筆成交另列，避免把不同時點的成交和高低點混用。
- **價格比較**　「較開盤」與「較前五日均價」分別對照當日開盤價與前五根已完成日 K 的收盤均價。後者排除當日 K 棒。均線頁的 MA5 則可納入當日有效成交，兩者可能不同。
- **成交量比較**　「量／五日均量」用當日累計張數除以前五根日 K 的全天平均張數。中線代表 100%，滿格代表 200% 以上，數字仍顯示實際比率。這項比較沒有按盤中經過時間推估全日成交量。
- **資料限制**　展開比較列可查日 K 截止日期、均價與均量，或查看無法比較的原因。昨收核對失敗、日 K 筆數不足或有公司行動提示時暫停跨日比較。缺欄顯示 `--`，有效的零成交量仍可顯示 0%。斷線、舊報價、參考價與備援報價會收起盤中比較列。

[手機預覽](assets/mobile-detail.png) · [桌面預覽](assets/screen-watchlist.png) · [明細操作測試](../tests/browser/detail-workspace.test.mjs)

## 技術分析工作區

在「技術分析」輸入股票代號或切換自選股，再選日 K、週 K 或月 K。石墨主圖與 MACD 共用橫軸。上方摘要描述最後一根，右側明細顯示獨立的報價快照。主圖橫滑或按左右鍵時，日期、開高低收、成交量、均線與 MACD 會跟著選取的 K 棒更新。

| 想做的事 | 操作與判讀 |
| --- | --- |
| 看單根變化 | 「較前」比較相鄰兩根收盤。K 棒的紅綠比較同一根的開盤與收盤。因此可以同時看到綠 K 和相對前一根收漲。週、月資料以該根累計到的日期為準。 |
| 比較兩個時點 | 選一根後按「比較」，再按左右鍵、前後按鈕或橫滑。價量與 MACD 的色帶標出同一段。百分比等於兩個收盤價之差除以較早的收盤價，反向選取也用同一個分母。「相隔」按 K 棒索引計算。 |
| 核對價格依據 | 計算使用目前圖表的收盤價，包含已套用的權息還原，未計交易成本。缺價、日期不明、估算還原或公司行動待確認時停止比較。換股、換週期、重載資料或縮小範圍使基準移出視窗時會解除比較。 |
| 簡化圖面 | 點 MA5、MA20 可分別開關均線。短虛線標示支撐，長虛線標示壓力。價軌空間有限時優先保留收盤價。平移放大圖時，右側標籤跟著可視區間末根更新。 |
| 放大查價 | 技術頁放大會延續範圍、均線開關與查價位置。從明細開啟或在放大圖切換週期時，小於 600px 先看近 30 根，其餘先看近 60 根。點鎖頭固定游標，可再按前後鍵或「最新」。手機橫向時可橫滑讀值列。 |

[桌面兩點比較](assets/screen-technical.png) · [手機主圖](assets/mobile-chart.png) · [手機放大圖](assets/mobile-zoom.png)

同一份合成行情、最近 60 根日 K，Chromium 在 390 × 844 視窗量得原版的 K 棒橫向繪圖範圍為 178px，石墨為 233px。320 × 844 則從 108px 增至 163px。量測使用 `candleWorkspace.geometry.chartWidth`，不含兩側座標及價位標籤。字體、警示內容與螢幕高度會影響首屏可見範圍。

## 盤中選股

桌面選左側「盤中選股」，手機預設從「更多 → 看盤工具 → 盤中選股」進入。石墨版頂部顯示觀察池，切回原版會隱藏這區。下方策略列的序號跟著目前排序變動。

- **範圍**　分母是已載入的股票，包含自選、預設與訊號股票。下方篩選不影響觀察池，也不能用這批股票推算全市場漲跌家數。
- **時間**　盤中只計入當日、本輪已確認且通過時效檢查的成交。斷線、缺價、備援、參考價或缺漲跌幅都不當成平盤。休市取可用成交或收盤中日期最新的同一天，最後成交可能早於收盤。
- **看排行**　漲跌幅度依絕對值排序，保留方向。也能依總量或週轉率排前五檔，缺少該欄的股票不參加該項排名。點一列開啟明細。漲跌幅絕對值或週轉率達 5% 的檔數採聯集，每檔只算一次。
- **族群強弱**　每檔等權，產業旁的數字是樣本數。長條以當次最大絕對平均漲跌幅為尺度，向右為漲、向左為跌。未知產業仍計入整體。重播的行情與分類皆為示範資料。

## 維護方式

- [styles.css](../styles.css) 提供原版樣式與共用排版。[appearance.css](../appearance.css) 先定義兩版共用的切換控制，再用 `:root[data-theme="graphite"]` 限定新版色票及元件。新增樣式時分清文字色、圖形色和漲跌停底色。
- [appearance.js](../appearance.js) 在載入樣式前讀取同一瀏覽器的 `stock1.theme.v1`。只有 `classic` 啟用原版。讀取失敗或值未知就用石墨，寫入失敗時提示本頁有效。偏好由同一網站的瀏覽器使用者共用，不送至伺服器。
- 自選列表偏好另存於 `stock1.watchDensity.v1`，只有 `detailed` 開啟完整價量。切換時只更新外觀與按鈕，保留排序、篩選與管理選取。原版不套用密度設定。Market Replay 的兩種偏好都只在本頁有效。
- 切換時同步狀態列和按鈕，再由 [app.js](../app.js) 排程重畫圖表。`chartPalette()` 每次繪圖讀一次樣式，保留原版各畫布原有的色碼。行情與提醒判定沿用同一套程式。
- [Market Replay 建置](../scripts/build-pages.mjs) 在外觀腳本加上 `data-preview`。展示重新整理後回到石墨，不存取站台外觀偏好。正式站的 [離線外殼](../sw.js) 同時快取外觀腳本與樣式。

## 驗證

`node --test tests/backend/quote-providers.test.mjs tests/frontend/market-pulse.test.mjs tests/browser/market-pulse.test.mjs` 可驗證產業資料、觀察池計算、手機導覽與外觀切換。

```sh
node --test tests/frontend/candle-comparison.test.mjs tests/frontend/chart-workspace-layout.test.mjs
node --test --test-concurrency=1 tests/browser/technical-mobile-chart.test.mjs tests/browser/technical-workspace.test.mjs tests/browser/candle-comparison.test.mjs tests/browser/zoom-workspace.test.mjs
node --test tests/frontend/detail-indicators.test.mjs tests/frontend/detail-pulse.test.mjs
node --test tests/browser/detail-workspace.test.mjs
node --test tests/frontend/watch-trend.test.mjs
node --test --test-concurrency=1 tests/browser/watch-scan.test.mjs tests/browser/watch-workspace.test.mjs
node --test tests/frontend/color-tokens.test.mjs tests/frontend/chart-theme.test.mjs
node --test --test-concurrency=1 tests/browser/appearance.test.mjs tests/browser/mobile-shell.test.mjs tests/browser/review-layout.test.mjs tests/browser/pwa-lifecycle.test.mjs tests/browser/market-replay.test.mjs
```

色票測試逐組檢查常用文字與底色的對比。瀏覽器測試涵蓋窄螢幕、放大字級、鍵盤、提醒草稿、偏好無法儲存、離線重開與重播隔離。安裝 WebKit 後，可設定 `STOCK1_QUOTE_WEBKIT=1` 驗證外觀和重播的 WebKit 路徑。
