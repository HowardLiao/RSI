# RD_SAMPLE 樣品管理系統（雛型 v0.1）

> **來源 Notion 頁面**：<https://rsiit.notion.site/RD_SAMPLE-v0-1-41475b430353816c862ed0679bfe9718>  
> **Notion Page ID**：`41475b43-0353-816c-862e-d0679bfe9718`

> 📌 
> 對應：RSI 1109 會議 · 待辦第 1 項「整理各廠區系統清單、串接方式，繪製架構圖與部署圖」
產出規格：[draw.io](http://draw.io)（`RD_SAMPLE_架構與部署.drawio`，含「系統架構圖」「部署拓撲圖」兩頁）＋本清單
盤點日期：2026-11-10（2026-11-12 依確認結果更新）｜盤點人：Duka Chen｜資料來源：程式碼、`*.Env.config`、`.gitlab-ci.yml`、DNS 解析、FND_LOOKUP、正式機工作排程器
本頁也當作其他系統盤點的**範本**。

## 檔案

- [draw.io](http://draw.io) 原始檔（兩頁；副檔名 .xml，[draw.io](http://draw.io) 可直接開啟）：
- 📎 [RD_SAMPLE_架構與部署.drawio.xml](./RD_SAMPLE_架構與部署.drawio.xml) (34.72 KiB)

- Git 版本：`rd/rd_sample` 專案的 `docs/architecture/`
## 系統架構圖（邏輯）

![連線上的 I01～I21 對應下方串接清單編號；灰色＝已停用](./RD_SAMPLE_系統架構圖.png)
*連線上的 I01～I21 對應下方串接清單編號；灰色＝已停用*

## 部署拓撲圖（IP／Port／協定）

![IP 依 DNS 解析與設定檔；灰色＝已停用](./RD_SAMPLE_部署拓撲圖.png)
*IP 依 DNS 解析與設定檔；灰色＝已停用*

## 一、系統卡

| 欄位 | 內容 |
| --- | --- |
| 系統代號 | RD_SAMPLE |
| 系統名稱 | 樣品管理系統（樣品單 MoNo 下單、製版、QC、出貨、工時、瑕疵、庫存、IE 分析） |
| 系統負責單位 | 軟體組（RD） |
| 使用單位／廠區 | 總部 RDI；廠區 RDV（代碼 RSV）、RDG（代碼 RSG）；RDC（RSC）、TY 桃園已停用 |
| 系統類型 | 自研 Web 系統＋批次程式 |
| 技術棧 | `ASP.NET` WebForms（.NET Framework 4.8）、C#、jQuery、Knockout.js、jqxGrid、Bootstrap；Tech Pack 解析器為 Python |
| 資料存取 | 自寫 `DataAcess`（`ADO.NET`，直接下 SQL），SQL Server 為主，另含 Oracle 驅動 |
| 程式組成 | `RD_Sample`（網站）、`RD_Batch`（Console 排程作業）、`DataAcess`（資料存取）、`AuthenticationUtilityDev` |
| 版控／CI | 自建 GitLab（192.168.10.134，rd/rd_sample）；Windows Runner（RDSMP1）執行 msbuild 後用 robocopy 部署 |
| 環境 | 正式 RDSMP2（192.168.0.22）、測試 RDSMP1（192.168.0.23） |
| 上版流程 | dev 分支：push 後自動部署測試站。master 分支：GitLab 排程或手動按鈕才部署正式站；部署前會備份有異動的舊檔 |

## 二、串接清單（Interface Inventory）

方向：→ 表示由 RD_SAMPLE 主動呼叫；← 表示對方呼叫 RD_SAMPLE。觸發：即時＝使用者操作時；排程＝RD_Batch 或排程器。

| 編號 | 對象系統 | 方向 | 串接方式／協定 | 端點（正式） | 觸發／頻率 | 用途 | 程式位置 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| I01 | 使用者瀏覽器（總部／廠區） | ← | HTTPS 443（HTTP 自動轉 HTTPS），頁面內以 AJAX JSON 呼叫 `[WebMethod]` | `rdsample.rsiapparel.com` | 即時 | 系統操作 | `*.aspx` / `*.aspx.cs` |
| I02 | SAM 主庫 RD_SAMPLE | → | SQL Server TDS 1433，`ADO.NET` 直接下 SQL | RDSMP2 / RD_SAMPLE | 即時＋排程 | 主要業務資料 | 全部 ViewModel（約 1,490 處 `GetDatabase("SAM")`） |
| I03 | PDFTAG（Tech Pack 庫） | → | TDS 1433 | RDSMP2 / PDFTAG | 即時 | Tech Pack 匯入與比對 | `SAM/DECONPDF/*` |
| I04 | Tech Pack 解析器（Python） | → | 本機程序呼叫（`PythonExePath`） | 站台 `\TP` | 即時 | PDF 解析 | `TechPackImport_ViewModel.cs` |
| I05 | 廠區 RD_SAMPLE 庫（RDV／RDG） | → | TDS 1433，經 DYXnet 跨國專線，總部直連廠區庫寫入 | RDV 192.168.185.123；RDG 192.168.193.65 | 排單存檔時即時觸發＋排程每 30 分鐘（Sync_RSV、Sync_RSG）；23:00–06:00 不同步 | 拋轉排單、樣品單、款式到製樣廠 | `Base/FactoryTransfer.cs`、`FactorySchemaSync.cs` |
| I06 | 總部 RD_SAMPLE（由廠區回拉） | ← | 廠區 SQL Server 以 Linked Server 連總部（TDS 1433）做 MERGE | `[192.168.0.22].[RD_SAMPLE]` | 隨 I05 同步 | 同步 FND_USER、FND_ROLE_USER | `FactoryTransfer.SyncTableFromHq` |
| I07 | D365 資料庫 AXDB | → | TDS 1433 直接讀（帳號 wms） | rsiaxdb1（192.168.0.131） | 即時＋排程（每晚 23:01～23:31） | 物料、顏色、客戶等主檔 | 約 23 處 `GetDatabase("AX")` |
| I08 | D365 F&O（AXSF） | → | HTTPS 443 OData/REST，Bearer Token；Token 從 HTTP 80 `/Auth` 取得 | `rsiax.rsiapparel.com`（AOS 192.168.0.124～.126）；Token：192.168.0.95/Auth | 即時 | 建立 MS/PO 入庫、庫存日記帳、查 PO/MS/庫存、BPM 相關 | `Base/ERP_API_Model.cs`、`BPM_API_Model.cs` |
| I09 | D365_Prod 資料庫 | → | TDS 1433 直接讀 | 192.168.0.95 / D365_Prod | 即時＋排程 | 物料、品項、顏色、客戶同步 | `ERP_Material.cs`、`RdsmpService.asmx.cs` |
| I10 | D365（ERP） | ← | SOAP（ASMX） | `/SAM/WEBSERVICE/RdsmpService.asmx` | ERP 端觸發 | RequestBOM、Synchronize_D365Items／Colors／Customers | `RdsmpService.asmx.cs` |
| I11 | MSC2003（舊 ERP，**已停用**） | → | TDS 1433 | 192.168.3.120 / MSC2003 | — | 物料主檔 | 約 11 處 `GetDatabase("MSC")` |
| I12 | MES IEPortal | → | TDS 1433 | RDSMP2 / IEPortal | 即時 | IE 工時 | `Mo_ViewModel.cs` |
| I13 | CQS | → | TDS 1433＋HTTP API（`/api/SysUser/CreateSysUser`） | RDSMP2 / CQS；API 打 CQS 前端站台 192.168.0.22:8012，由該站台的 IIS ARR 反向代理把 `/api` 轉到 8011 後端 | 即時 | 建立 CQS 系統使用者 | `FND/FND004ViewModel.cs` |
| I14 | BPM（UOF 簽核） | → | SOAP（HTTP 80 `/PublicAPI/System/Authentication.asmx`、`/WKF/Wkf.asmx`）＋SMB 檔案分享 | LABBPM 192.168.1.225 | 即時 | 測試報告送簽、附件 | `TestReport_ViewModel.cs`、`Web References/BPM_*` |
| I15 | FindImage 以圖找圖 API | → | HTTPS 8081 | 192.168.0.23:8081（測試機） | 即時 | 以圖搜圖 | `PicList_ViewModel.cs` |
| I16 | AWS EC2 AI 推論服務 | → | HTTP 8000（公網） | 98.84.29.205:8000 `/submit_inference_job` | 即時 | 圖片推論 | `InferenceClient.cs` |
| I17 | 翻譯 API（LLM 14B） | → | HTTP 80（公網） | 98.93.175.234 `/translate` | Tech Pack 匯入時；只對 UA 客戶，有總開關 | 備註翻譯 | `TechPackImport_ViewModel.cs` |
| I18 | 郵件伺服器 | → | SMTP 587 | `mail.rsiapparel.com`（192.168.8.64） | 即時＋排程（通知每 5 分鐘） | 通知信、報表、批次錯誤信（mis_erp@） | `Base/MailSender.cs` |
| I19 | HRM 請假檔 | → | SMB 檔案分享 | `\\192.168.0.22\hrm` | 排程每天 10:45（SyncHRM） | 讀取請假資料 | `RD_Batch/Main.cs` |
| I20 | 附件檔案 | → | 檔案路徑（實體路徑記在 FND_LOOKUP） | RDSMP2（192.168.0.22）本機 `E:\RD_SAMPLE\...` | 即時 | 瑕疵、款式等附件 | `ArchiveRootOverride` 相關 |
| I21 | GitLab CI | ← | HTTP（拉程式碼）＋SMB 445 robocopy | GitLab 192.168.10.134 → 測試機本機路徑、正式機 `\\192.168.0.22\d$` | dev push、master 排程或手動 | 建置與部署 | `.gitlab-ci.yml` |

### RD_Batch 作業（摘要）

約 35 種，以第一個參數決定要跑哪一支。下表列出有對外串接的作業：

| 作業 | 串接 | 說明 |
| --- | --- | --- |
| ScheduleSummary、DailySewnReport、SendNotification | I02、I18 | 排單總表、每日車縫報表、通知信 |
| UpdateMaterialFromERP、InsertMaterialFromERP、GetERPItemId、UpdateColorFromERP、UpdateCustomerColorMappingFromERP | I07／I09 | ERP 主檔同步（GetERPItemId 由程式呼叫） |
| InsertMaterialFromMSC | I11 | MSC 物料同步（**已停用**，MSC 為舊 ERP） |
| FactoryTransfer | I05／I06 | 廠區同步 |
| HRMGetLeaveData | I19 | 讀取請假檔 |
| UpdateIE、ForceCloseMo、MoveMoFiles、DeleteFileByDays 等 | I02、I20 | 內部維護；ForceCloseMo 等為一次性執行 |

### RD_Batch 排程

**執行主機**：RDSMP2 正式機（192.168.0.22）`D:\EXP`，由 Windows 工作排程器執行（2026-11-10 查自正式機排程）。

| 排程名稱 | 執行檔 | 頻率 | 串接 |
| --- | --- | --- | --- |
| SendNotification | SendNotification.bat | 每天全天，每 5 分鐘 | I02、I18 |
| Sync_RSV | Sync_RSV.bat | 每天全天，每 30 分鐘（程式內 23:00–06:00 不同步） | I05／I06 |
| Sync_RSG | Sync_RSG.bat | 每天全天，每 30 分鐘（2026-08-31 起） | I05／I06 |
| Sewn Daily Report | DailySewnReport.bat | 週一～六 06:01 | I02、I18 |
| SyncHRM | SyncHRM.bat | 每天 10:45 | I19 |
| RD Daily Report (New) | ScheduleSummary.bat | 週一～六 21:01 | I02、I18 |
| UpdateColorFromERP1 | updateColorFromERP.bat | 每天 23:01 | I07／I09 |
| UpdateColorMappingFromERP | updateColorMappingFromERP.bat | 每天 23:15 | I07／I09 |
| insertMaterialFromERP | InsertMaterialERP.bat | 每天 23:19 | I07／I09 |
| updateMaterialFromERP | updateMaterialERP.bat | 每天 23:31 | I07／I09 |
| SP_FITSOP_NT | SP_FITSOP_NT.bat | 每週日 20:00 | I02 |
| DeleteRpaFile | DeleteRpaFile.bat | 每週日 02:07 | 檔案清理 |
| UpdateCustEstSMV | UpdateCustEstSMV.bat | 每半年（1/1、7/1 10:58） | I02 |

已執行完、仍留在排程器的一次性工作：MoveMoFile_Onetime（2025-07-21）、MoveMoFiles_onetime（2026-05-22）、reStartSQLServer（2022-07-07，結果碼 0xC000013A，執行被中斷）。建議清掉，避免日後誤觸發或混淆。

程式裡有、但正式機沒有排程的作業：InsertMaterialFromMSC 等 MSC 相關作業已停用（MSC 為舊 ERP）；ForceCloseMo 等為一次性執行；GetERPItemId 由程式呼叫。

## 三、部署節點清單

| 節點 | IP | 角色 | 服務／Port |
| --- | --- | --- | --- |
| RDSMP2（正式） | 192.168.0.22 | 正式 Web＋DB＋批次 | IIS 443/80（`rdsample.rsiapparel.com`）；SQL 1433（RD_SAMPLE、PDFTAG、IEPortal、CQS）；SMB（hrm、web_backup）；附件 `E:\RD_SAMPLE`；RD_Batch `D:\EXP` |
| RDSMP1（測試） | 192.168.0.23 | 測試 Web＋DB＋輔助服務 | IIS 80（`test-rdsample.rsiapparel.com`）；SQL 1433（RD_SAMPLE 正式副本、PDFTAG、CQS）；CQS 8012／8011；FindImage 8081；GitLab Runner |
| GitLab | 192.168.10.134 | 版控＋CI | HTTP 80 |
| D365 AOS | 192.168.0.124～.126 | ERP | HTTPS 443（`rsiax.rsiapparel.com`） |
| D365 外掛主機 RSIMDW1 | 192.168.0.95 | Token 服務＋D365_Prod 庫 | HTTP 80 `/Auth`；SQL 1433 |
| rsiaxdb1 | 192.168.0.131 | D365 AXDB | SQL 1433 |
| MSC DB | 192.168.3.120 | 舊 ERP 資料庫（**已停用**） | SQL 1433 |
| LABBPM | 192.168.1.225 | UOF BPM | HTTP 80（SOAP）；SMB |
| mail | 192.168.8.64 | 郵件 | SMTP 587 |
| RDV 廠區 DB | 192.168.185.123 | 廠區 RD_SAMPLE | SQL 1433（經 DYXnet 專線） |
| RDG 廠區 DB | 192.168.193.65 | 廠區 RD_SAMPLE | SQL 1433（經 DYXnet 專線） |
| TY（桃園）DB | 192.168.5.123 | 廠區 RD_SAMPLE（**已停用**） | — |
| AWS 推論 | 98.84.29.205 | 公有雲 | HTTP 8000 |
| AWS 翻譯 | 98.93.175.234 | 公有雲 | HTTP 80 |

## 四、盤點時發現的風險（給稽核與後續改善參考）

| # | 項目 | 說明 | 建議 |
| --- | --- | --- | --- |
| R1 | 設定檔有明碼帳密 | `Web.config` 與 `*.Env.config` 內有 DB sa 密碼、D365 Client Key、BPM API 密碼，其中 `Web.config` 已納入 git 版控 | 改用 DPAPI／`aspnet_regiis` 加密 connectionStrings，或改由環境變數、Vault 注入；並更換已外流的金鑰 |
| R2 | 一律使用 sa 帳號 | 所有 SQL 連線（含廠區）都用 sa | 每個系統建立最小權限帳號 |
| R3 | 正式站依賴測試機 | 正式 FindImage_API 指向測試機 192.168.0.23:8081 | 把服務搬到正式機，或明確列為正式服務並納入監控 |
| R4 | 對公網用 HTTP 明文 | AWS 推論（8000）與翻譯 API（80）沒有 TLS | 改用 HTTPS，或走 VPN／API 閘道 |
| R5 | 跨國直連資料庫 | 廠區同步是總部用 TDS 1433 直連廠區 DB（每 30 分鐘），廠區再以 Linked Server 連回總部 | 對應會議方針「舊系統外層包裝 API」：後續可改為經 YARP 閘道的 API 拋轉 |
| R6 | SQL 字串串接 | 約半數 SQL 以字串串接組成（另一半已參數化） | 逐模組改為 `DatabaseParameter` |
| R7 | 跨系統直讀 DB | 直接讀 AXDB、D365_Prod、IEPortal 的資料表；MSC（舊 ERP）已停用但程式仍有約 11 處連線 | 列入 API 盤點（待辦第 2 項），標註 QPS 與資料表相依；清除 MSC 殘留程式 |

## 五、繪圖規範（本雛型採用，建議全集團沿用）

- 一個系統一個 `.drawio` 檔，至少包含「系統架構圖（邏輯）」與「部署拓撲圖（IP／Port／協定）」兩頁；兩頁連線上的編號（I01…）都對應本清單的串接編號
- 顏色：藍＝本系統元件、黃＝本系統資料庫、綠＝其他內部系統、紫＝ERP、橘＝廠區、紅＝公有雲／外部、灰＝已停用或未使用；虛線框＝待確認
- 連線：實線＝即時呼叫、虛線＝排程／批次；標籤寫「編號＋協定＋Port」
- 檔案放在 GitLab 的 `docs/architecture/`，`.drawio` 原始檔與匯出的 PNG 一起提交
