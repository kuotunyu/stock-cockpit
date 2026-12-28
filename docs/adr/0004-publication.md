# ADR 0004　凍結首次正式清單，更正另存

**已採用，回溯記錄**　／　選股發布與前向驗證

成績單要回答「當時發出的清單，後來怎麼了？」若用最新重算結果覆蓋歷史清單，後來加入的股票也會被當成當時已選出。若每次重算都新增一批正式樣本，重試次數又會改變分母。

## 同一天的兩份清單

[交換發布順序](https://kuotunyu.github.io/stock-cockpit/#replay)。示範的 A 只有 2330，B 有 2330 和 1101。兩份清單都完整且符合標準掃描範圍。

| 到達順序 | 第一次 | 第二次 | 第三次 | 正式追蹤 |
| --- | --- | --- | --- | --- |
| A → B → A | A 正式 | B 更正 | 重用 A | 2330 |
| B → A → B | B 正式 | A 更正 | 重用 B | 2330、1101 |

[發布規則](../../verification-policy.mjs)用策略、交易日與選股版本組成發布鍵。[`publishVerification`](../../forward-verification.mjs#L592) 在寫入草稿內查找相同輸入指紋與完整狀態，能重用就直接回傳。計算、觀察、抓取時間不單獨造成新修訂。

- 未完成掃描只保存暫定紀錄。完整但非標準範圍的結果供研究使用。
- 首份完整且標準的清單取得正式身分。之後的不同內容另存更正，不回寫原追蹤清單。
- 完整掃描可以選出零檔。保留這次採集成功的證據，不憑空增加一筆報酬。

## 發布了，開盤前就看得到嗎？

正式身分與可用時間分開保存。第一次提交記錄開始寫入的下界，確認可讀後[另存時間上界](../../server.mjs#L8153)。確認失敗時保留原清單，等下次實際讀到才能補證。

以次日 09:00 開盤為例，若 08:59:59 開始寫，09:00:01 才確認可讀，現有證據不足以判斷開盤前是否可用。次開觀察保持 `pending / timing-uncertain`。若開始寫入的時間等於或晚於開盤時間，才列 `noEntry / late-publication`。[時間邊界測試](../../tests/backend/verification-population.test.mjs#L49-L62)同時檢查兩種情況。

## 代價與重審條件

需要保留多份證據，正式結果也可能繼續反映當時的錯誤輸入。若要研究更正後的績效，可另列可追溯的比較組。若進場、成本或報酬口徑改變，應分開模型身分並重新檢查分母，不能只看發布鍵相同就合計。

[首次發布變更](https://github.com/kuotunyu/stock-cockpit/commit/1a8efc5342bc5e768afe13fb1caf7371ba146304) · [模型身分與成熟窗口](../verification.md) · [跳空未進場案例](../postmortems.md#gap)

## 驗證

```sh
node --test --test-concurrency=2 tests/backend/verification-policy.test.mjs tests/backend/demo-replay.test.mjs tests/backend/verification-publication-dedupe.test.mjs tests/backend/verification-population.test.mjs
```

[全部決策](README.md) · [系統架構](../architecture.md)
