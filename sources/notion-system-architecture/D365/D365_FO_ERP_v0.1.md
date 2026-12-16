# D365 F&O（ERP）（雛型 v0.1）

> **來源 Notion 頁面**：<https://rsiit.notion.site/D365-F-O-ERP-v0-1-41475b430353810a9165de9dd5a80ef0>  
> **Notion Page ID**：`41475b43-0353-810a-9165-de9dd5a80ef0`

> 📌 
> 對應：RSI 1109 會議 · 待辦第 1 項「整理各廠區系統清單、串接方式，繪製架構圖與部署圖」
產出：`D365_架構與部署.drawio`（「系統架構圖」「部署拓撲圖」兩頁）＋本清單；格式沿用 RD_SAMPLE 雛型
盤點日期：2026-11-10（2026-11-12 依確認結果更新）｜盤點人：Duka Chen
資料來源：GitLab `d365/d365`（C# 外掛：Local.WebApi、[D365.Report](http://D365.Report).Service、Local.Batch、ERP_WMS_inventory）的設定檔與 CI、Notion「API List」（X++ Custom Service 與 C# 外掛 API 清單）、`rd_sample` 的呼叫端程式、內網 DNS 正反解
主機角色與呼叫端已由 ERP 組確認（2026-11-12）。

## 檔案

- [draw.io](http://draw.io) 原始檔（兩頁；副檔名 .xml，[draw.io](http://draw.io) 可直接開啟）：
- 📎 [D365_架構與部署.drawio.xml](./D365_架構與部署.drawio.xml) (42.38 KiB)

- Git 版本：`rd/rd_sample` 專案的 `docs/architecture/`
## 系統架構圖（邏輯）

![連線編號 D01～D21 對應下方串接清單；灰色＝已停用或未使用](./D365_系統架構圖.png)
*連線編號 D01～D21 對應下方串接清單；灰色＝已停用或未使用*

## 部署拓撲圖（IP／Port／協定）

![IP 依內網 DNS 正反解；主機角色已由 ERP 組確認](./D365_部署拓撲圖.png)
*IP 依內網 DNS 正反解；主機角色已由 ERP 組確認*

## 一、系統卡

| 欄位 | 內容 |
| --- | --- |
| 系統代號 | D365 |
| 系統名稱 | Microsoft Dynamics 365 Finance & Operations（ERP） |
| 部署型態 | **地端部署（LBD，Local Business Data）**：Service Fabric 叢集＋SQL Server＋ADFS，全部在總部機房 |
| 系統負責單位 | ERP 組 |
| 公司別 | 預設 DataAreaId＝GRSI |
| 客製範圍 | X++ model：JCOM_WebServices（顧問廠商 JCOM）、RSI_WebServices（自研）；對外 Custom Service 共 14 個 Service Group、31 個 Service、80 個 operation |
| 外掛中介層 | C#（.NET Framework 4.8 / `ASP.NET Web API 2`）：Local.WebApi（24 支 API）、`D365.Report.Service`（26 支報表 API）、Local.Batch（排程）、ERP_WMS_inventory（ERP 與 WMS 庫存比對）；部署在 RSIMDW1（192.168.0.95） |
| 環境 | 正式：`rsiax.rsiapparel.com`；測試：`labax.rsiapparel.com`（LAB）；開發：RSIAXDEV1～9 開發 VM |
| 認證 | 使用者與服務呼叫都走地端 ADFS（`d365ffoadfs.rsict.com.tw`）的 OAuth2；外掛 `/Auth` 代為取得 Bearer Token |
| 版控／CI | C# 外掛：GitLab `d365/d365`，Runner 在 RDSMP1，dev 分支部署 UAT、master 分支部署 Prod（robocopy 到 `\\192.168.0.95\d$\D365\{UAT,Prod}`）。X++：check-in 後由 Build＋Test 主機 RSIAXDBT1（192.168.0.130）建置，經 LCS 部署套件上版 |

## 二、串接清單（Interface Inventory）

方向：→ 由 D365（含外掛）主動呼叫；← 對方呼叫 D365。

| 編號 | 對象系統 | 方向 | 串接方式／協定 | 端點（正式） | 觸發 | 用途 | 依據 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D01 | 使用者瀏覽器（總部／廠區） | ← | HTTPS 443，ADFS 登入 | `rsiax.rsiapparel.com`（AOS ×3，DNS 輪詢） | 即時 | ERP 操作 | DNS |
| D02 | ADFS | → | OAuth2／OpenID（HTTPS 443） | `d365ffoadfs.rsict.com.tw`（192.168.0.109） | 即時 | 使用者登入、服務 Token | 外掛設定檔 |
| D03 | AXDB（D365 主資料庫） | → | SQL Server TDS 1433，資料庫鏡像（Failover Partner） | RSIAXDB1 .131／RSIAXDB2 .132 | 即時 | D365 交易資料 | 外掛設定檔 |
| D04 | SSRS／Management Reporter | → | 內部（Service Fabric 叢集內） | RSIAXSRS1 .129；RSIAXMR1／MR2 .127～.128 | 即時 | 單據報表、財務報表 | ERP 組確認 |
| D05 | RD_SAMPLE | ← | HTTPS 443 `/api/services/...`（Bearer Token） | JCOM_ImportJournalServices、JCOM_LBServices、JCOM_MatTransServices、RSI_Services、RSI_SynchronizeDataToRDSampleServices | 即時 | 物料入庫、日記帳、MS／PO 查詢、主檔同步 | rd_sample `ERP_API_Model.cs`、RouteFile |
| D06 | RD_SAMPLE | ← | HTTP 80 | Local.WebApi `GET /Auth`（RSIMDW1） | 即時 | 代取 D365 Token | rd_sample `AX_token` 設定 |
| D07 | RD_SAMPLE | ← | TDS 1433 直接讀（帳號 wms） | AXDB | 即時＋排程 | 物料、顏色、客戶主檔 | rd_sample 約 23 處 `GetDatabase("AX")` |
| D08 | 其他呼叫端：MES、WMS、APS、QMS | ← | HTTPS 443 `/api/services/...` | JCOM_MESToERPServices、JCOM_SalesOrderToMES、JCOM_ProductionServices、JCOM_LDServices、JCOM_APSServices、RSI_QMS 等 | 呼叫頻率待 API 盤點（待辦第 2 項） | 生產工單、報工、領料、出貨、MES 拋轉 | Notion X++ 清單 |
| D09 | 外掛 Local.Batch | → | HTTPS 443 `/api/services/RSI_Services/RSI_DailyBatch/*` | AOS | 排程 | 每日同步：產地、目的地、款式、顏色、客戶、IE SMV 等參數 | `D365.Services.RouteFile.json` |
| D10 | 外掛（三支程式） | → | TDS 1433 直接讀（帳號 sa） | AXDB | 即時＋排程 | 報表與查詢直接讀 D365 資料表（約 22 處） | `ConnectionStrings["AX"]` |
| D11 | ODS | → | TDS 1433 | 192.168.0.7（反解 RSIESB1）／ODS | 即時＋排程 | 報表資料來源；ODS 物料、銷售控制 | Report API、Local.Batch 設定 |
| D12 | MSC2003（舊 ERP，**已停用**） | → | TDS 1433 | 192.168.0.120／MSC2003 | — | MSC 版報表（物料需求、採購） | Report API 設定 |
| D13 | 廠區 WMS（8 廠） | → | TDS 1433，經跨國專線（帳號 whuser） | 下表 | 即時＋排程 | 庫存報表、ERP 與 WMS 庫存差異比對 | Report API、ERP_WMS_inventory |
| D14 | RD_SAMPLE 資料庫 | → | TDS 1433 | RDSMP2 192.168.0.22／RD_SAMPLE | 即時 | Local.WebApi「RD 樣品」API（8 支） | Local.WebApi 設定 |
| D15 | RSIERP 資料庫 | → | TDS 1433（EF） | 192.168.0.11／RSIERP（殘留設定，程式未呼叫，見 R9） | — | — | Local.Batch 設定 |
| D16 | 外掛自用庫 | → | TDS 1433 | RSIMDW1／D365_Prod、D365_Uat | 即時 | Buyfile、參數、檔案紀錄 | 外掛設定檔 |
| D17 | 報表檔案下載 | ← | HTTP 80 | `http://192.168.0.95/Storage/...` | 即時 | 報表 API 回傳的是檔案下載網址 | Report API 程式 |
| D18 | 郵件 | → | SMTP 587 | `mail.rsiapparel.com` | 排程 | 庫存差異通知、批次錯誤通知（mis_erp@） | ERP_WMS_inventory |
| D19 | 報表 API 呼叫端 | ← | HTTP 8085（Prod）／8082（UAT） | `D365.Report.Service` | 即時 | EDD 報表匯出；呼叫端為 D365 畫面 | Notion C# API 清單 |
| D20 | GitLab CI | ← | HTTP（拉程式碼）＋SMB 445 robocopy | GitLab 192.168.10.134 → Runner RDSMP1 → `\\192.168.0.95\d$\D365` | dev／master push | C# 外掛建置與部署 | `.gitlab-ci.yml` |
| D21 | D365（ERP） | → | SOAP（ASMX） | RD_SAMPLE `/SAM/WEBSERVICE/RdsmpService.asmx` | ERP 端觸發 | RequestBOM、Synchronize_D365Items／Colors／Customers | rd_sample I10 |

### 廠區 WMS 資料庫（D13）

| 廠區代碼 | IP | 資料庫 |
| --- | --- | --- |
| RSA | 192.168.50.6 | WareHousing |
| RSB | 192.168.33.11 | WareHousing |
| TOP | 192.168.33.124 | WareHousing |
| RSG | 192.168.168.6 | WareHousing |
| RSK | 192.168.60.9 | WareHousing |
| RSV | 192.168.97.8 | WareHousing |
| SY | 192.168.180.34 | WareHousing |
| RVT | 192.168.113.34 | WareHousing |

### X++ Custom Service（依 Service Group）

明細見 [Notion 頁面](https://rsiit.notion.site/fc1d3df40dfa4b269c365643d1e49d74)。

| Service Group | Service 數 | Operation 數 | 用途／呼叫端 |
| --- | --- | --- | --- |
| JCOM_MatTransServices | 4（MS、MT、MAB、ADJ） | 16 | 物料異動；RD_SAMPLE、WMS |
| JCOM_SalesServices | 3 | 8 | 款式、裝箱、客戶發票 |
| JCOM_ProductionServices | 3 | 6 | 生產工單、報工、領料；MES |
| JCOM_SalesOrderToMES | 3 | 4 | 銷售訂單拋 MES |
| JCOM_MESToERPServices | 1 | 1 | MES 回拋 ERP |
| JCOM_NonMPOPickingJournalService | 1 | 3 | 非 MPO 領料日記帳 |
| JCOM_ImportJournalServices | 1 | 2 | 日記帳匯入；RD_SAMPLE |
| JCOM_BomImportFromRDServices | 1 | 2 | 從 RD 系統匯入 BOM |
| JCOM_LBServices | 2 | 2 | 供應商裝箱、PO 查詢；RD_SAMPLE |
| JCOM_LDServices | 1 | 1 | LD |
| JCOM_APSServices | 1 | 1 | 物料需求；APS |
| JCOM_PrepareMaterialService | 1 | 1 | 備料 |
| RSI_Services | 8（DailyBatch、Agent、Buyfile、ConfirmInfo、BomTable、OpenPo、QMS、Abnormal） | 30 | 外掛排程、Buyfile、QMS 等 |
| RSI_SynchronizeDataToRDSampleServices | 1 | 3 | 品項、顏色、客戶同步給 RD_SAMPLE |

## 三、部署節點清單

### 正式環境（[rsiax.rsiapparel.com](http://rsiax.rsiapparel.com)）

| 主機 | IP | 角色 | 服務／Port |
| --- | --- | --- | --- |
| RSIAXAOS1～3 | 192.168.0.124～.126 | AOS（Service Fabric 應用節點） | HTTPS 443；以 DNS 輪詢到三台 |
| RSIAXEO1～3 | 192.168.0.121～.123 | Orchestrator 節點 | Service Fabric |
| RSIAXMR1～2 | 192.168.0.127～.128 | Management Reporter | — |
| RSIAXSRS1 | 192.168.0.129 | SSRS 報表 | — |
| RSIAXDB1／DB2 | 192.168.0.131／.132 | AXDB 主庫＋鏡像 | SQL 1433 |
| RSIADFS2 | 192.168.0.109 | ADFS（`d365ffoadfs.rsict.com.tw`） | HTTPS 443 |

### 測試環境（[labax.rsiapparel.com](http://labax.rsiapparel.com)）

| 主機 | IP | 角色 |
| --- | --- | --- |
| LABAXAOS1～2 | 192.168.0.84～.85 | AOS（DNS 輪詢） |
| LABAXEO1～3 | 192.168.0.81～.83 | Orchestrator |
| LABAXDB1 | 192.168.0.86（另 .90 也反解為同名） | AXDB |
| LABAXDB2 | 192.168.0.80（另 .87 也反解為同名） | AXDB 鏡像 |
| LABAXSRS1 | 192.168.0.88 | SSRS |
| LABAXMR1 | 192.168.0.89 | Management Reporter |
| LABAXMON1 | 192.168.0.133 | 監控 |
| LABAXDVM4 | 192.168.0.94 | 第四台開發機，暫無人使用 |

### 開發環境

| 主機 | IP | 說明 |
| --- | --- | --- |
| RSIAXDEV1 | 192.168.0.91 | Onebox 開發機（usnconeboxax1aos） |
| RSIAXDEV2／3／8／9 | 192.168.0.92／.93／.100／.105 | 開發 VM |
| RSIAXDBT1 | 192.168.0.130 | Build＋Test 主機：把 check-in 的 X++ 程式建置成部署套件 |

### 中介層與周邊

| 主機 | IP | 角色 | 服務／Port |
| --- | --- | --- | --- |
| RSIMDW1 | 192.168.0.95 | D365 外掛中介層（**Prod 與 UAT 同一台**） | IIS：Local API Prod 80、Report API Prod 8085、Local API UAT 8081、Report API UAT 8082；Local.Batch（Prod／UAT）；SQL 1433（D365_Prod、D365_Uat）；Storage 檔案 |
| RSIMDW2 | 192.168.0.116 | 原 SVN 主機，暫無其他用途 | — |
| RSIESB1 | 192.168.0.7 | ODS 資料庫 | SQL 1433 |
| MSC DB | 192.168.0.120 | MSC2003（舊 ERP，**已停用**） | SQL 1433 |
| RSIERP | 192.168.0.11 | 殘留設定（見 R9） | SQL 1433 |
| RDSMP2 | 192.168.0.22 | RD_SAMPLE 正式庫與網站 | SQL 1433、HTTP 80 |
| RDSMP1 | 192.168.0.23 | GitLab Runner（d365 專案） | — |
| GitLab | 192.168.10.134 | 版控＋CI | HTTP 80 |

## 四、盤點時發現的風險

| # | 項目 | 說明 | 建議 |
| --- | --- | --- | --- |
| R1 | 外掛 API 沒有驗證，且會代發 D365 Token | Local.WebApi 與 Report API 都沒有驗證；`GET /Auth` 不需任何憑證就回傳 D365 的 Bearer Token，等於內網任何人都能拿到可呼叫 D365 服務的權杖 | 最優先處理：`/Auth` 加呼叫端驗證或 IP 白名單；中長期改由 API 閘道（YARP）統一驗證 |
| R2 | 設定檔有明碼帳密並進版控 | d365 repo 的 Web.config／App.config 含 sa 密碼、ADFS Client Secret、WMS 帳密 | 加密設定檔或改用 Vault；更換已進版控的密碼與 Client Secret |
| R3 | 直讀 AXDB 繞過 D365 權限 | 外掛（sa）與 RD_SAMPLE（wms）直接讀 D365 資料表，不受 D365 安全角色控管，D365 升版改表時也會壞 | 讀取改走 Custom Service／OData，或建唯讀報表庫；至少改用最小權限帳號 |
| R4 | 正式與測試共用主機 | RSIMDW1 同時跑 Prod 與 UAT 的 API、排程與資料庫 | 拆成兩台，或至少把 Prod／UAT 帳號與資料夾權限隔離 |
| R5 | 跨國直連 8 廠 WMS 資料庫 | Report API 與 ERP_WMS_inventory 以 TDS 1433 直連各廠 WMS | 納入頻寬試算（待辦第 5 項）；中長期改為各廠 API 或入湖 |
| R6 | 內網 HTTP 明文 | Local API（80）、Report API（8081／8082／8085）、Storage 下載都走 HTTP | 改 HTTPS |
| R7 | 資料湖方針與部署型態不符 | 1109 文件規劃「D365 透過 Synapse Link 產出 Parquet」，但 Synapse Link 是雲端版 D365 的功能，地端 LBD 版本應無法使用 | 請顧問確認；地端可改由 AXDB 唯讀複本或 ODS 抽取入湖 |
| R8 | DNS 紀錄不一致 | 192.168.0.121 反解為 RSIMAE2，正解 RSIAXEO1 卻也指向它；192.168.0.7 反解為 RSIESB1，但 RSIESB1 正解是 192.168.5.7；LABAXDB1／DB2 各有兩筆 IP | 清理 DNS，作為資產清冊（Open-AudIT／phpIPAM）的基準 |
| R9 | 殘留設定 | RSIERP（192.168.0.11）：Local.Batch 的 App.config（Debug／DebugVM／ReleaseVM）都還有 `RSIERPEntities` 連線（sa），方案裡也還有 [RSIERP.Data](http://RSIERP.Data)／RSIERP.Domain 兩個專案（只有一張 `IE_SETTING` 表），但沒有任何程式呼叫；MSC2003 為舊 ERP 已停用，Report API 仍保留 MSC 連線與 MSC 版報表 | 移除殘留的連線設定與專案，避免被誤認為仍在使用，也減少設定檔中的 sa 密碼 |

## 五、後續

1. 各系統呼叫 X++ Custom Service 的頻率，併入待辦第 2 項 API 盤點
2. 清除 RSIERP、MSC 的殘留設定與專案（R9）
