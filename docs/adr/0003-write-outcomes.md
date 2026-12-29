# ADR 0003　寫入先落盤，回應遺失先核對

**已採用，回溯記錄**　／　提交與結果確認

使用者新增一筆交易後，瀏覽器在收到回應前斷線。伺服器可能還在排隊，也可能已經存好。若前端立即產生新交易 ID 重送，同一次操作就可能入帳兩次。

## 伺服器何時讓讀者看見新資料

[`commitDbMutation`](../../persistence.mjs#L67) 將修改排進同一條佇列。輪到這筆操作時，從當下已提交的資料建立獨立草稿。寫入失敗就丟棄草稿，下一筆從已提交版本重新開始。若先修改共用物件再非同步存檔，失敗的內容可能被下一筆成功寫入帶進主檔。

[`writeFileAtomic`](../../persistence.mjs#L150) 排他建立暫存檔、寫入、同步檔案內容、關閉，再以改名替換主檔。`enqueueSave` 成功後才把草稿發布到記憶體。父目錄同步只能盡力執行，[Windows 斷電後仍可能回到舊版本](https://github.com/kuotunyu/stock-cockpit/commit/d48ab59568b6333f98e46ebfff0dcb38aaf035da)。

## 瀏覽器如何確認這一次操作

自選股、提醒、交易計畫及交易帳本使用 [`putConfirmedResource`](../../app.js#L1538)。假設送出時版本為 `rev = 7`，回應遺失後，先讀回最新資料。

| 讀回結果 | 可下的結論 | 前端動作 |
| --- | --- | --- |
| 仍是 7，或暫時無法讀取 | 原請求可能還在排隊 | 保留待確認狀態與草稿，不自動補送 |
| 已大於 7，內容符合原意圖 | 需要的狀態已存在 | 確認原操作，不再新增 |
| 已大於 7，內容不符 | 其他操作也可能推進版本 | 顯示衝突，要求核對，不用新版本強蓋 |

使用者再次明確儲存時先重讀，仍可重試才送**原請求和原版本**。[後端版本檢查](../../server.mjs#L966)會拒絕過期版本。若原操作確認成功時草稿已改動，新內容仍要另存。

**版本前進為何還不夠？** 假設使用者把手填的 0 元手續費清空，要恢復估算。另一個分頁新增交易也會推進版本。核對時必須確認原交易的費用來源已回到估算，僅檢查交易 ID 或金額都可能誤判。[測試涵蓋這兩種結果](../../tests/frontend/write-outcome.test.mjs)。

## 適用範圍與重審條件

待確認資料只保存在目前頁面，切換帳號後不得沿用。這套流程不保存密碼、憑證或復原請求，也無法證明是哪個請求寫出了相同狀態。若需要跨重新載入、自動離線補送或稽核每筆請求，應評估伺服器保存操作 ID、結果與保留期限，並測試重複投遞及換帳號情境。

[原始變更](https://github.com/kuotunyu/stock-cockpit/commit/f75b670b438d5c5238fff710a5c1952de5af7db3) · [儲存邊界](0002-storage.md)

## 驗證

```sh
node --test --test-concurrency=2 tests/backend/atomic-write.test.mjs tests/backend/api-persistence-rollback.test.mjs tests/backend/write-confirmation.test.mjs tests/frontend/write-outcome.test.mjs
```

[全部決策](README.md) · [系統架構](../architecture.md)
