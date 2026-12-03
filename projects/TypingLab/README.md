# TypingLab

| 目錄 | 用途 |
| --- | --- |
| [src/TypingLab.Web](src/TypingLab.Web) | Blazor、Web API、Identity 與 EF Core 資料模型和遷移 |
| [tests](tests) | PostgreSQL 持久化驗證與繁中輸入法 PoC 的瀏覽器測試 |
| [prototypes/typing-ime](prototypes/typing-ime) | 可獨立開啟的 JavaScript 短文輸入原型 |
| [docs/development-packages](docs/development-packages) | 開發包的決策、驗收紀錄與操作說明 |

在根目錄開啟 [TypingLab.slnx](TypingLab.slnx)，並依 [本機啟動與資料庫操作說明](docs/development-packages/DEV-002.md#本機啟動) 執行。輸入法原型的操作與驗收見 [DEV-001 紀錄](docs/development-packages/DEV-001.md)。

## DEV-003 短文成績同步驗收

本機網站用 `localhost` 連到同一台電腦上的 API。關閉 Wi-Fi 或拔除網路線後，瀏覽器仍可能連到本機 API。驗收離線時，請在 TypingLab 分頁的開發者工具 **Network** 將連線設定切成 **Offline**，並保持開發者工具開啟。若在第一篇完成後按 Enter，應停在原篇顯示等待連線。要測第二篇打到一半離線，請先在線上載入第二篇，再切成 Offline。

1. 登入學生帳號，開始短文挑戰，輸入至少一個字並練習一秒以上。將瀏覽器開發者工具設為 Offline，按 ESC，再選「正常結束挑戰」。結果頁應立即顯示成績及「尚未儲存」。
2. 恢復連線，等畫面顯示「已儲存」後到「紀錄查詢」。只應出現一筆該場結果。先打錯再修正的位置應保留第一次錯字。
3. 要驗證登入過期，可在結果待同步時移除網站的 Identity 登入 Cookie，再恢復連線。結果頁應出現重新登入表單。換用不同帳號時應保留結果並停止同步，重新登入原帳號才可續傳。
4. 待同步時點「開始新挑戰」。取消應保留舊結果。確認應放棄舊結果，即使離線導致新場開不起來也不恢復。

瀏覽器自動化由 `node tests/typing-ime/acceptance.cjs` 執行，需安裝 Playwright 並使用專用 PostgreSQL 測試資料庫。測試會模擬已寫入但回覆遺失、HTTP 503、單次 20 秒逾時、10 秒及 30 秒自動重試，以及手動同步後仍只出現一筆歷史。指令預設連線到 `http://localhost:5080`，可用 `TYPINGLAB_TEST_URL` 覆寫。
