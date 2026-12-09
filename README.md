# 中興大學 EMBA 校友回娘家報名網站

目標網址：https://emba.bcb.com.tw

已實作報名頁、贊助方案卡片、多人後台、Email 帳號與密碼登入、匯款確認通知、QR Code／手動報到、保證金處理、CSV 匯出、操作與寄信紀錄。

本套件尚未正式部署。預覽檔僅供確認畫面與表單互動，不保存報名、不寄信。

## 已確認需求

- 標題：興情相聚・2026 中興大學 EMBA 校友回娘家。
- 日期：2026/12/12（六），18:00–20:30，地點潮港城 3 樓。
- 主視覺使用提供的紅、黑、金復古舞台圖。邀請文案改用「致中興 EMBA 卓越校友」25 週年版本，依提供內容保留段落及換行。
- 本人免費，NT$1,000 出席保證金；攜伴 NT$2,500／人。不串接線上付款。
- 餐食選擇：葷食／素食，必填；攜伴者餐食不同時於備註註明同行者葷素人數。保存至後台、通知信與匯出名單。
- 匯款帳號後五碼與匯款日期置於備註之後、送出按鈕之前。
- 姓名、級別、組別、是否攜伴、電話、Email、匯款資訊、保證金選擇及同意規定必填。
- 級別 91–115 及其他；組別保留全部原選項，兩者使用下拉選單。
- 攜伴時才顯示人數，1、2、3、4、其他（正整數）。
- 匯款帳號後五碼為文字，不限制字數或數字格式。
- 贊助「是」才顯示所有方案卡片及自行填寫金額；各方案權益依原圖保留。
- 商品贊助為價值 NT$100,000 以上的商品，顯示額外提供商品，不併入現金匯款。
- 保證金原選擇及後台實際處理狀態分開。保留每次修改人員與時間。
- 同一 Email 可多次報名，每次編號獨立；同次送出重試採識別碼避免重複建立。
- 上線立即開放，不設截止與名額上限；後台可設定台灣時間的開始與截止時間。
- 所有管理者享相同報名管理權限，僅主管理者可管理工作人員帳號。
- 主管理者：owenhsu626@gmail.com。
- 寄件名稱：中興大學 EMBA 校友回娘家活動小組。
- 送出報名寄「資料已收到／待核對」；核對匯款完成寄第二封信及報到 QR Code。
- 公開聯絡窗口待補，可在後台填入。

## 技術架構

部署到使用者自己的 Cloudflare 帳號，使用 Workers Static Assets + Workers API + D1。前端靜態檔案與後端在同一網域，避免跨網域登入問題。這是將原先 Pages＋後端方案整合為單一部署，仍使用 Cloudflare 的免費起步架構；請在帳號確認當前免費額度。

活動通知使用 Resend API；後台登入改用帳號與密碼，不依賴寄信服務。必須先完成寄件網域驗證並設定有效寄件地址。Resend 是尚未連接的寄信服務選項，其免費用量與 Cloudflare 分開計算。

## 本機檢查

需要 Node.js 24（測試使用內建 SQLite）。

```bash
npm ci
npm run check
npm test
npm run build
```

`npm run build` 執行 Wrangler dry-run，僅建置驗證，不部署。

## 部署步驟

1. 在自己的電腦登入 Cloudflare：

```bash
npx wrangler login
npx wrangler d1 create emba-homecoming-2026
```

2. 將回傳的真實資料庫 ID 填入 `wrangler.jsonc` 的 `database_id`。不要使用原本佔位文字。

3. 套用正式資料庫結構：

```bash
npx wrangler d1 migrations apply emba-homecoming-2026 --remote
```

4. 在 Resend 驗證寄件網域，選用已驗證的地址。將下列值透過互動式 secret 提示輸入，勿填進程式碼或聊天：

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_FROM
```

5. 部署：

```bash
npm run deploy
```

6. 在 Cloudflare Workers 專案的 Settings → Domains & Routes 新增 Custom Domain `emba.bcb.com.tw`。Cloudflare 可管理相關 DNS；若該子網域已有服務，先確認現有記錄用途再調整。

7. 正式網域啟用後，用 `https://emba.bcb.com.tw/admin.html` 輸入 Email 帳號與密碼登入。主管理者可新增／重設工作人員密碼；登入期限 8 小時，停用帳號或重設密碼會登出該帳號。

8. 驗收：送出一筆測試報名、收到第一封信、核對匯款、收到第二封信、掃描報到碼、處理保證金、匯出名單、設定截止時間檢查截止頁，再恢復截止留空。相機需 HTTPS 與裝置授權。QR Code 只用於識別報名，報到操作仍需工作人員登入。

## 上線仍待完成

- Cloudflare 帳號部署授權、真實 D1 資料庫及自有網域绑定。
- Resend 帳號／API 金鑰、寄件網域驗證與寄件地址。
- 兩封通知信實際送達驗收，正式手機／桌面版視覺與相機掃碼驗收。
- 活動聯絡窗口及主辦方的資料使用說明待提供；不得自行捏造。

## 管理提示

- 後台提供報名、匯款、報到與保證金處理狀態。修改不會自動辦理銀行匯款或捐贈。
- 匯款確認觸發通知。若寄信失敗，於通知紀錄按「重試寄送」。寄信 API 接受不代表已送达收件匣。
- 若多位人員同時修改同一筆報名，後存者會收到重新載入提示。
- 名單、Email 與操作紀錄 API 均檢查登入；帳號管理另檢查主管理者身份。
- CSV 可由 Excel 開啟，含 UTF-8 BOM 與公式注入防護。
- 聯絡電話及匯款文字在 CSV 中仍可能被 Excel 自動當成數字；匯入時將這兩欄設為文字以保留開頭 0。
- 目前名單 API 一次載入全名單，適合此活動起步；如果報名量達大量資料規模，應再加入分頁。
- 保留原活動海報中的文字與白色報名碼佔位。網頁另有可點擊的報名入口；若提供無文字主視覺素材，可再更新海報區。

## 來源文件

- Cloudflare Static Assets：https://developers.cloudflare.com/workers/static-assets/binding/
- D1 API：https://developers.cloudflare.com/d1/worker-api/d1-database/
- Resend Send Email：https://resend.com/docs/api-reference/emails/send-email

本機自動化驗證涵蓋 17 項整合與 DOM 行為測試。尚未執行正式 Cloudflare 執行環境、真实寄信與裝置相機測試。

## 帳號密碼登入（最新變更）

後台改用 Email 帳號與密碼，舊 OTP 流程已移除。正式切換前，在 Cloudflare Worker 安全設定 `ADMIN_INITIAL_PASSWORD` Secret（12–128 字元），主管理者帳號為 `owenhsu626@gmail.com`。套用 `0002_password_login.sql` 會清除舊登入 session；既有工作人員需由主管理者設定密碼。首次登入將初始密碼轉為加鹽 PBKDF2-SHA256 雜湊；後續更改初始化 Secret 不會重設既有密碼。成功初始化後可移除該 Secret。

主管理者在「工作人員帳號」輸入 Email 與新密碼，可新增或重設密碼；密碼重設與停用均會登出該帳號。不提供預設正式密碼，勿將密碼貼入聊天、程式碼、日誌或封裝。

## 保證金退還與桌次預留

名單依原選擇顯示免退還、未退還、已退還。現金退還者在匯款確認並報到後，可使用每列末端的快速退還按鈕，確認現金已交付後記錄為已退還；操作人員與時間保留在稽核紀錄。非現金退還及免保證金者不得使用此操作。

新增桌次欄位，空白顯示待安排，管理畫面可手動填寫，CSV 匯出包含桌次；需套用 0003_table_number.sql。CSV 匯入桌次入口目前預留且未啟用。後續收到姓名、桌次檔案後，再實作預覽、同名／未匹配姓名處理及正式匯入，不應直接依重複姓名覆寫。

## 現場報到測試站

- 來賓報到 `/check-in`。現場入口 QR Code 可從 `/api/event/entry-qr.svg` 下載。
- 工作人員 `/service-desk`。既有一般工作人員或主管理者帳號可辦理贈品兌換及現金保證金退費。
- 來賓以完整姓名查詢，接著核對級別及組別。若同名且級別、組別皆相同，或仍需核對款項，會引導到現場櫃台。沒有桌次的報名會顯示「請洽服務台」。
- 贈品可掃描 QR Code 或輸入來賓頁顯示的人工兌換代碼。兩種方式都由工作人員確認，並共用同一筆兌換紀錄。測試站透過獨立 D1，使用虛構名單，且無寄信金鑰。
- 現金退費名單在報到前依報名時間預先分配從 `R12001` 開始的編號。後續符合退費資格的人會取得下一號。來賓報到後才會看到編號，櫃台可輸入完整編號或五位數字。
- 測試站於報到結果底部顯示桌次示意圖。正式圖可放入 `public/assets/`，並在正式環境的 `EVENT_SEATING_MAP` 設定相對本站的圖片網址。

測試站的部署設定為 `wrangler.staging.jsonc`。第一次建立測試資料庫後，可用下列指令套用資料庫遷移並加入虛構名單。基礎管理帳號需另在測試資料庫設定。

```sh
npx wrangler d1 migrations apply DB --remote --config wrangler.staging.jsonc
npx wrangler d1 execute DB --remote --config wrangler.staging.jsonc --file staging/demo.sql
npx wrangler deploy --config wrangler.staging.jsonc
```

正式站沿用 `emba.bcb.com.tw` 與原本的 D1 綁定。驗收後先套用報到相關的三個待執行遷移（`0005` 到 `0007`），再以正式設定部署程式。可在正式設定填寫 `CHECKIN_OPENS_AT`（含時區的 ISO 8601 時間）控制自助報到開放時間。

## Excel 桌次匯入

工作人員在管理後台開啟「桌次匯入」，下載範本或選擇自己的 `.xlsx` 工作表。每列至少需有桌次和姓名或報名編號。用報名編號能直接核對，僅有姓名時可用級別及組別區分同名。檔案比對後會列出需新增報名、需人工核對及仍無座位的人員。確認套用後，相符的資料會以本次提供的桌次為主。

測試站先顯示獨立登入頁，使用帳號 `emba-stage` 與 Wrangler secret `STAGING_ACCESS_PASSWORD`。登入後的保護工作階段有效 8 小時；後台仍需另用測試工作人員帳號登入。每次部署測試站都要用 `--secrets-file` 傳入未納入版控的本機 JSON 檔，避免新版本缺少存取密碼。測試站使用獨立 D1 複本。

修改 Excel 讀取套件版本後，可用 `npm run build:excel-reader` 重新產生前端使用的讀取模組。
