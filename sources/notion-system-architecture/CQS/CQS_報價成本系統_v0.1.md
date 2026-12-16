# CQS 報價成本系統（雛型 v0.1）

> **來源 Notion 頁面**：<https://rsiit.notion.site/CQS-v0-1-41475b43035381afa897fcff55b80dd1>  
> **Notion Page ID**：`41475b43-0353-81af-a897-fcff55b80dd1`

> 📌 
> 對應：RSI 1109 會議 · 待辦第 1 項｜格式沿用 RD_SAMPLE、D365 雛型
盤點日期：2026-11-10（2026-11-12 依確認結果更新）｜盤點人：Duka Chen
資料來源：GitLab `cqs/cqs`（CQSService、CQS_Batch、cqs-vue 的設定與程式）、既有流程圖 `Doc/20240829_CQS.drawio.html`、Notion「API List」的 CQS API 清單（177 支）、內網 DNS 與連接埠探測、正式機工作排程器
注意：repo 裡的 `appsettings.json` 是**測試機的值**（ERP 指向 LAB 的 labaxdb1）；正式機設定已於 2026-11-12 確認（ERP 連 RSIAXDB1、BPM 用 [bpm.rsiapparel.com](http://bpm.rsiapparel.com)）。

## 檔案

- [draw.io](http://draw.io) 原始檔（兩頁；副檔名 .xml，[draw.io](http://draw.io) 可直接開啟）：
- 📎 [CQS_架構與部署.drawio.xml](./CQS_架構與部署.drawio.xml) (23.4 KiB)

- Git 版本：`rd/rd_sample` 專案的 `docs/architecture/`
## 系統架構圖（邏輯）

![連線編號 C01～C13 對應下方串接清單；紅線＝直接寫入 D365 資料庫](./CQS_系統架構圖.png)
*連線編號 C01～C13 對應下方串接清單；紅線＝直接寫入 D365 資料庫*

## 部署拓撲圖（IP／Port／協定）

![連接埠 8011／8012 已實測可連；8012 以 IIS ARR 轉送 /api、/rd](./CQS_部署拓撲圖.png)
*連接埠 8011／8012 已實測可連；8012 以 IIS ARR 轉送 /api、/rd*

## 一、系統卡

| 欄位 | 內容 |
| --- | --- |
| 系統代號 | CQS |
| 系統名稱 | 報價成本系統（Cost Sheet）：物料主檔維護、產生／核准報價單（內部、外部）、報價歷程、報價用量回寫 ERP、實際用量成本分析 |
| 系統負責單位 | ERP 組 |
| 技術棧 | 前端：Vue 3＋Vite＋TypeScript（SPA）；後端：CQSService（.NET 8 / `ASP.NET Core` Web API，EF Core）；批次：CQS_Batch（.NET 8 Console） |
| API 數量 | 177 支（CostSheet 63、Material 40、ERP 12、系統管理 34、其他 28），明細見 Notion「CQS API 清單」 |
| 認證 | IIS Windows 整合驗證（AD 帳號），登入後以 AD 帳號對應 CQS 的系統使用者 |
| 資料庫 | CQS（主庫）；另讀 PDFTAG、RD_SAMPLE（同一個 SQL 執行個體，跨庫查詢）、D365 AXDB |
| 環境 | 正式：RDSMP2（192.168.0.22）Web 8012、API 8011；測試：RDSMP1（192.168.0.23）Web 8012、API 8011 |
| 版控／CI | GitLab `cqs/cqs`（192.168.10.134）；**沒有 CI**；目前以手動複製檔案覆蓋伺服器的方式部署 |

## 二、串接清單

| 編號 | 對象系統 | 方向 | 串接方式／協定 | 端點（正式） | 觸發 | 用途 | 依據 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C01 | 使用者瀏覽器 | ← | HTTP 8012，Windows 整合驗證 | `http://192.168.0.22:8012` | 即時 | 系統操作 | BPM 設定 CQSUrl、連接埠探測 |
| C02 | CQSService API | 內部 | HTTP 8011 `/api/*`（前端 SPA 呼叫） | `http://192.168.0.22:8011` | 即時 | 前後端 | `.env.production` |
| C03 | CQS 資料庫 | → | TDS 1433（EF Core） | RDSMP2／CQS | 即時＋排程 | 主要業務資料 | `CQSDatabase` |
| C04 | PDFTAG（Tech Pack 解構） | → | TDS 1433 | RDSMP2／PDFTAG | 即時 | 由 Tech Pack 產生報價行、料號對照 | `PDFDatabase` |
| C05 | RD_SAMPLE 資料庫 | → | 同一 SQL 執行個體跨庫查詢（`RD_SAMPLE.dbo.*`） | RDSMP2／RD_SAMPLE | 即時＋排程（每天 01:00） | 物料、顏色、客戶、用碼量 | `commonFunction.cs`、RDSAMPLEInsertMaterial |
| C06 | D365 AXDB | → | TDS 1433 直接讀（EF，帳號 sa） | RSIAXDB1（192.168.0.131）；git 內為 LAB 的 labaxdb1（測試值） | 即時 | ERP 料號、BOM、實際發料 | `ERPDatabase` |
| C07 | D365 AXDB（經 Linked Server） | → | SQL Server Linked Server `[RSIAXDB1].[AXDB]` | RSIAXDB1（192.168.0.131） | 即時 | 取系統 SMV（JCOM_GarmentSMVValue） | `costSheetFunction.cs` |
| C08 | **D365 AXDB（寫入）** | → | TDS 1433 **直接 UPDATE** | `UPDATE BOM SET JCOM_BOMQTYQUOTE` | 使用者操作即時觸發（API 啟動 CQSUpdateERPBOMQtyQuote） | 報價用量回寫主 BOM 的 quote usage | `CQSUpdateERPBOMQtyQuote.cs` |
| C09 | D365 外掛 Local.WebApi | → | HTTP 80 `/rd/MarkAndTrimInfo` | RSIMDW1（192.168.0.95） | 即時 | 取 RD 樣品的馬克與副料資訊 | 前端以相對路徑呼叫，由 8012 站台的 IIS ARR 反向代理轉送到 RSIMDW1（測試機實測） |
| C10 | BPM（UOF 簽核） | → | SOAP over HTTPS（Authentication.asmx、Wkf.asmx） | [bpm.rsiapparel.com](http://bpm.rsiapparel.com)（192.168.8.226）；測試 labbpm（192.168.1.225） | 即時 | 報價單送簽（依利潤率決定加簽）；表單內含連回 CQS 編輯頁的連結 | `BPMService.cs` |
| C11 | RD_SAMPLE | ← | HTTP `/api/SysUser/CreateSysUser` | `192.168.0.22:8012`，經 ARR 轉送到 8011 | 即時 | RD_SAMPLE 建帳號時同步建 CQS 使用者 | rd_sample `FND004ViewModel.cs` |
| C12 | 郵件 | → | SMTP 25（帳號 Notify） | 192.168.0.35（RSIMBX1） | 批次執行時 | 批次結果通知 | `CQS_Batch/MailSender.cs` |
| C13 | RD_SAMPLE 網站 | → | 頁面連結 | `https://rdsample.rsiapparel.com/SAM/STYLE/` | 即時 | 從報價單開啟 RD 款式頁 | `RDSampleWeb` 設定 |

### CQS_Batch 作業與觸發方式

**執行主機**：RDSMP2 正式機（192.168.0.22）`D:\CQSService\Batch\CQS_Batch.exe`，與 API 在同一台（2026-11-10 查自正式機排程與程式）。

| 作業 | 方向 | 觸發方式 | 說明 |
| --- | --- | --- | --- |
| RDSAMPLEInsertMaterial | RD_SAMPLE → CQS | Windows 工作排程器 `CQS_RDSAMPLEInsertMaterial`，每天 01:00；另可由物料畫面手動觸發 | RD 物料寫入 CQS |
| CQSUpdateERPBOMQtyQuote | CQS → **AXDB（寫入）** | **使用者操作即時觸發**：API `InsertCQSUpdateERPBOMBatch` 以 Process.Start 啟動 | 報價用量回寫 D365 主 BOM |
| CQSCreateCABatch | AXDB → CQS | 使用者操作即時觸發：API `CreateCostAnalyze`、`InsertCreateCABatch` 以 Process.Start 啟動 | 依實際發料計算各色組實際用量 |
| TPInsertMaterial | PDFTAG → CQS | **已停用** | Tech Pack 料號寫入物料主檔並對照 ERP |
| ERPUpdateMaterial | AXDB → CQS | **已停用** | 更新 ERP 物料 |

排程器另有一筆一次性的 `20251219_補CQSMat`（a_TEST.bat，2025-12-20 補資料），已執行完，建議清掉。repo 內 CQS_Batch 設定的 CQS 庫指向 RDSMP1（192.168.0.23，測試機），正式機使用主機上的設定。

## 三、部署節點清單

| 節點 | IP | 角色 | 服務／Port |
| --- | --- | --- | --- |
| RDSMP2（正式） | 192.168.0.22 | CQS 正式 Web＋API＋DB＋CQS_Batch | IIS：Web 8012（ARR 轉送 /api、/rd）、API 8011（HTTP）；SQL 1433（CQS、PDFTAG、RD_SAMPLE 同執行個體） |
| RDSMP1（測試） | 192.168.0.23 | CQS 測試 Web＋API＋DB | IIS：Web 8012、API 8011；SQL 1433 |
| RSIAXDB1 | 192.168.0.131 | D365 AXDB | SQL 1433（直讀、直寫、Linked Server） |
| LABAXDB1 | 192.168.0.86 | D365 測試 AXDB | SQL 1433（測試設定） |
| RSIMDW1 | 192.168.0.95 | D365 外掛 Local.WebApi | HTTP 80 |
| BPM 正式 | 192.168.8.226（[bpm.rsiapparel.com](http://bpm.rsiapparel.com)） | UOF | HTTPS 443 |
| BPM 測試 | 192.168.1.225（[labbpm.rsiapparel.com](http://labbpm.rsiapparel.com)） | UOF | HTTPS 443 |
| RSIMBX1 | 192.168.0.35 | 郵件 | SMTP 25 |
| CQS_Batch | 192.168.0.22（RDSMP2） | 批次 | `D:\CQSService\Batch`；Windows 工作排程器＋API 以 Process.Start 啟動 |
| GitLab | 192.168.10.134 | 版控（無 CI） | HTTP 80 |

## 四、盤點時發現的風險

| # | 項目 | 說明 | 建議 |
| --- | --- | --- | --- |
| R1 | **直接寫入 D365 資料庫** | 使用者在畫面操作時，API 啟動 CQS_Batch 以 `UPDATE BOM SET JCOM_BOMQTYQUOTE` 直接改 AXDB，繞過 D365 的商業邏輯、權限與稽核紀錄；D365 升版或 BOM 結構調整時會出錯，也無法從 D365 追查是誰改的 | 最優先：改為呼叫 D365 Custom Service（X++）寫入，或請 ERP 組提供回寫用的 service |
| R2 | 設定檔明碼帳密進版控 | `appsettings.json` 含 sa 密碼、BPM API 帳密與金鑰 | 改用 User Secrets／環境變數／Vault；更換已進版控的密碼 |
| R3 | 直讀 AXDB、Linked Server 連 D365 | 以 sa 直讀 AXDB，CQS 的 SQL 執行個體另有 Linked Server 連 RSIAXDB1 | 改最小權限唯讀帳號；中長期改走 API |
| R4 | 全部 HTTP 明文 | Web 8012、API 8011 都沒有 TLS，且以 IP 加 Port 存取、沒有網域名稱 | 掛網域與 HTTPS（可跟 RD_SAMPLE 一樣用反向代理） |
| R5 | Swagger 與 CORS 全開 | 正式環境開著 Swagger；CORS `AllowOrigin: *` | 正式關閉 Swagger，CORS 限定前端網域 |
| R6 | SQL 字串串接 | 多處 SQL 以 `string.Format` 或字串相加組成，部分值來自前端 | 改參數化查詢 |
| R7 | 與 RD_SAMPLE 強耦合 | 跨庫直接查 RD_SAMPLE 資料表，RD_SAMPLE 改表會讓 CQS 壞掉 | 列入 API 盤點，改為 RD_SAMPLE 提供 API 或檢視表 |
| R8 | 沒有 CI／部署紀錄 | repo 沒有 `.gitlab-ci.yml`；目前手動複製檔案覆蓋伺服器，沒有建置與上版紀錄，也無法確認正式機上的版本對應哪個 commit | 比照 RD_SAMPLE、D365 外掛導入 GitLab CI 與上版審批（待辦第 11 項） |
| R9 | 正式設定不在版控 | repo 只有測試值，正式值只在主機上，無法稽核 | 比照 RD_SAMPLE 的 `*.Env.config` 作法，把環境差異獨立成檔並記錄 |

## 五、補充說明

1. **8012 前端站台的轉發（IIS ARR）**：CQS 前端是 Vue 打包後的靜態網站，放在 IIS 8012 站台。網頁裡呼叫 `/api/...`、`/rd/...` 都是相對路徑，也就是先打回 8012 自己；8012 站台裝了 IIS ARR（Application Request Routing）反向代理，把 `/api/*` 轉給 8011 的 CQSService、把 `/rd/*` 轉給 D365 外掛 RSIMDW1。開發時這兩條轉發由 `vite.config.ts` 的 proxy 負責，正式與測試環境則由 ARR 負責（2026-11-12 於測試機實測：8012 的回應帶 `X-Powered-By: ARR/3.0`）。RD_SAMPLE 呼叫 `8012/api/SysUser/CreateSysUser` 能成功，也是因為這條轉發。
2. **既有流程圖的「IE 系統」**：是另一組負責的獨立系統，不是 CQS 的一部分；CQS 程式本身是從 AXDB 的 `JCOM_GarmentSMVValue` 取系統 SMV。
