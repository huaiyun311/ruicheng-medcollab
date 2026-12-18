# 睿程醫材 3D 協作平台

Web APP 開發期末專題，第 B 組。合作對象：睿程生醫股份有限公司（骨科醫材新創）。

> 所有示範資料、截圖與測試都是合成的，不含病患資料或企業未公開設計。

**公開示範站：<https://backend-production-2db56dbe.up.railway.app>**（首頁介紹本專案，登入後可操作示範專案；帳號密碼請向組員索取。使用 Railway 免費試用額度，到期服務會停止。）

---

## 1. 這個專題解決什麼問題

睿程生醫的工程師把 3D 模型（STL）透過 LINE 傳給合作醫師，醫師用文字或截圖回覆修改意見，確認則靠口頭或「已讀」。2026/10/14 訪談負責人後，我們發現三個問題：

| 問題 | 現況 |
|---|---|
| 版本與修改原因散落 | 檔案埋在聊天訊息裡，只能靠檔名（如 `_final2`）分辨版本 |
| 醫師意見對不到位置 | 手機打不開 STL，只能看截圖、用文字描述「哪裡要改」 |
| 確認紀錄難以追查 | 誰在什麼時候同意哪一版沒有正式紀錄；醫材送審卻需要完整設計歷程 |

這個網站把**版本、醫師意見、簽核**放進同一個專案，並保留完整的修改歷程。

## 2. 主要功能

| 功能 | 說明 |
|---|---|
| 登入與角色權限 | 管理員、醫師、工程師、廠商四種角色；只有受邀成員看得到專案，權限在後端檢查 |
| 專案與成員管理 | 建立專案、邀請成員，設定唯讀／可編輯／專案管理 |
| STL 分塊上傳與版本 | 瀏覽器計算 SHA-256 並分塊上傳；背景 worker 組檔、驗證、計算體積、檢查網格是否封閉，成功後自動編版號並連到父版本 |
| 3D 定點回饋 | 醫師在瀏覽器旋轉模型，點選位置留下意見，記錄 XYZ 座標、提出者與時間 |
| 版本回應關聯 | 工程師上傳新版時勾選這一版回應了哪些意見；只能回應舊版的意見，不可重複關聯 |
| 簽核鎖版 | 醫師或管理員填理由、再輸入一次密碼簽核；記錄簽核人、時間、理由 |
| 簽核後資料保護 | 鎖定後不能再新增、修改、刪除意見，也不能補上關聯（API 回 409）；要修改只能上傳新版 |
| 溯源圖與時間線 | 一張圖看出每一版從哪版改來、回應了哪些意見、誰簽核 |
| 手機瀏覽 | 響應式版面，手機可檢視模型與意見 |

## 3. 技術與架構

| 層級 | 技術 |
|---|---|
| 前端 | React、Vite、React Router、Three.js（React Three Fiber）、React Flow |
| 後端 | Python、FastAPI、SQLAlchemy、Alembic、JWT（python-jose）、bcrypt |
| 資料庫 | MySQL 8 |
| 檔案儲存 | MinIO（S3 相容物件儲存） |
| 背景處理 | Redis＋RQ worker、numpy-stl |
| 執行環境 | Docker Compose |

```
瀏覽器（React・Three.js）
   │  /api/v1（JSON＋JWT、分塊表單）
FastAPI（同一網址也提供前端）
   ├── MySQL：使用者、專案、成員、版本、回饋、版本關聯、簽核、事件
   ├── MinIO：分塊暫存與正式 STL；瀏覽器以 15 分鐘有效的簽名網址直接下載
   └── Redis 佇列 ──► RQ Worker：組檔 → 比對 SHA-256 → 算體積、檢查網格 → 更新版本狀態
```

## 4. 安裝與執行

### 需求

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)（Windows、macOS）或 Docker Engine＋Compose（Linux）
- 本機連接埠 **18080**（網站）與 **19010**（檔案下載）沒有被其他程式占用
- 第一次建置需要從原始碼編譯 MinIO，約需 5–10 分鐘，之後會使用快取

### Windows（PowerShell）

```powershell
git clone https://github.com/huaiyun311/ruicheng-medcollab.git
cd ruicheng-medcollab
./start-ms3.ps1
docker compose -f docker-compose.ms3.yml exec backend python seed_demo.py
```

### macOS／Linux

```bash
git clone https://github.com/huaiyun311/ruicheng-medcollab.git
cd ruicheng-medcollab
docker compose -f docker-compose.ms3.yml build
docker compose -f docker-compose.ms3.yml up -d --wait --wait-timeout 240
docker compose -f docker-compose.ms3.yml exec backend python seed_demo.py
```

完成後開啟 **<http://127.0.0.1:18080/login>**。

- 啟動時會自動執行資料庫遷移（`alembic upgrade head`），並建立四個測試帳號。
- `seed_demo.py` 會透過正式的上傳 API 建立 3 個示範專案、7 個版本、醫師意見與簽核紀錄。只需執行一次；同名專案已存在時會略過。
- API 文件（Swagger）：<http://127.0.0.1:18080/docs>

### 停止與重設

```bash
docker compose -f docker-compose.ms3.yml stop      # 停止，保留資料
docker compose -f docker-compose.ms3.yml down -v   # 刪除容器與所有資料（資料庫、檔案）
```

重設成初始示範狀態：先 `down -v`，再重新啟動並執行 `seed_demo.py`。

## 5. 示範帳號

`seed_demo.py` 建立的帳號，密碼皆為 **`Demo-2026!`**：

| 角色 | 名稱 | 帳號 |
|---|---|---|
| 管理員 | 陳怡安 | chen.admin@demo.example |
| 醫師 | 林志明 | dr.lin@demo.example |
| 醫師 | 黃雅琪 | dr.huang@demo.example |
| 工程師 | 王子豪 | eng.wang@demo.example |
| 工程師 | 李佩珊 | eng.li@demo.example |
| 廠商 | 宏達精密加工 | vendor.hongda@demo.example |

自動測試使用的帳號（啟動時自動建立，密碼 `MS3-demo-only-2026`）：`admin@ms3.example`、`doctor@ms3.example`、`engineer@ms3.example`、`vendor@ms3.example`。

> 這些帳號密碼只供本機示範。公開示範站使用另外設定的密碼，沒有寫在文件裡；自行部署時請更換所有密碼與金鑰（見 [docs/DEPLOY.md](docs/DEPLOY.md)）。

## 6. 操作流程（輸入 → 處理 → 輸出）

以示範專案「顱骨修補網板｜個案 C03」為例，建議開兩個瀏覽器視窗（一般＋無痕），分別登入工程師與醫師：

1. **醫師** `dr.lin`：開啟專案 →「留言與標註」，在 v1 模型上看到已標註的意見。
2. **工程師** `eng.wang`：「檔案」頁填寫版本說明、勾選「這一版處理了哪些回饋」、選擇 `backend/demo/models/cranial_mesh_v2.stl`，按「上傳為 v2」。
3. **系統**：分塊上傳 → 背景驗證 → 自動建立 v2，並把勾選的意見標為「已在新版處理」。這個示範檔案有開口，版本卡片會提示「網格未封閉，體積僅供參考」。
4. **醫師**：切到 v2，填寫簽核理由、輸入密碼，按「簽核並鎖定 v2」。輸錯密碼會停在原頁顯示錯誤。
5. **醫師／管理員**：開「溯源圖」，看到 v1 → v2 的連線與 v2 回應的意見；簽核後標註工具消失，意見無法再修改。
6. **廠商** `vendor.hongda`：登入後只看得到受邀的一個專案，沒有新增意見的按鈕。

「下顎骨重建鈦板｜個案 A12」已有完整的 v1 → v3 與簽核紀錄，可直接檢視結果。完整的現場 Demo 腳本見 [docs/DEMO.md](docs/DEMO.md)。

## 7. 測試資料

| 檔案 | 用途 |
|---|---|
| `backend/demo/models/*.stl` | 7 個合成示範模型：下顎骨鈦板 v1–v3、脛骨截骨導板 v1–v2、顱骨修補網板 v1–v2（v2 刻意保留開口） |
| `backend/demo/models/anchors.json` | 示範意見在模型上的座標 |
| `tests/sample-tetrahedron.stl` | 邊長 10 mm 的四面體，理論體積 1000/6 mm³，供自動測試驗證體積計算 |

## 8. 自動測試

服務啟動後執行（共 25 項）：

```powershell
./test-ms3.ps1      # Windows，結果另存為 final-results.xml
```

```bash
docker compose -f docker-compose.ms3.yml exec -T backend python -m pytest \
  delivery_tests/test_upload_chain.py delivery_tests/regression.py tests/test_feedback_review.py -v
```

預期結果 `25 passed`：

| 檔案 | 內容 |
|---|---|
| `tests/test_upload_chain.py`（10 項） | 實際經過 MySQL、MinIO、Redis／RQ 的上傳鏈：完整上傳與下載、缺塊續傳、分塊損毀、整檔雜湊錯誤、上傳到簽核與追溯、角色與專案隔離、參數邊界、工作綁定版本、網格封閉標示、雲端用同網址檔案連結 |
| `tests/regression.py`（13 項） | 權限、簽核密碼、重複簽核、廠商不可新增意見、鎖定後不可修改／刪除／新增意見與關聯、關聯規則、API 時間帶 UTC |
| `backend/tests/test_feedback_review.py`（2 項） | 定點意見保存在所選版本、意見需要完整 XYZ 座標 |

測試會建立名稱以「MS3 integration」開頭的合成專案，不會刪除既有資料。各測試案例編號（TC01–TC25）與結果見期末報告第 4.8 節與 [docs/MS3.md](docs/MS3.md)。

## 9. 目錄結構

```
ruicheng-medcollab/
├── backend/
│   ├── app/
│   │   ├── routers/        # API：auth、projects、upload、versions、feedbacks、workspace…
│   │   ├── models/         # SQLAlchemy 資料表
│   │   ├── schemas/        # 請求與回應格式（Pydantic）
│   │   ├── dependencies/   # JWT 驗證、專案權限檢查
│   │   ├── storage.py      # MinIO 存取與簽名網址
│   │   └── timeutil.py     # API 時間一律輸出 UTC
│   ├── alembic/            # 資料庫遷移
│   ├── worker.py           # 背景處理：組檔、驗證 SHA-256、算體積、檢查網格
│   ├── delivery_app.py     # 同一網址提供 API 與前端
│   ├── seed_ms3.py         # 建立測試帳號與材料（啟動時自動執行）
│   ├── seed_demo.py        # 建立示範專案
│   └── demo/models/        # 示範 STL
├── frontend/
│   └── src/
│       ├── pages/          # 專案列表、專案詳情、溯源圖、管理頁…
│       ├── components/     # 3D 檢視器、意見面板、成員、BOM…
│       └── api/client.js   # API 呼叫與登入狀態處理
├── tests/                  # 完整環境整合測試與回歸測試
├── docker/                 # 後端與 MinIO 的 Dockerfile
├── docker-compose.ms3.yml  # 整合版：前後端＋MySQL＋MinIO＋Redis／RQ
├── docker-compose.yml      # 後端開發用
├── start-ms3.ps1           # Windows 一鍵建置與啟動
├── test-ms3.ps1            # Windows 一鍵執行測試
└── docs/                   # Demo 腳本、MS3 說明
```

## 10. 主要 API

所有路徑以 `/api/v1` 開頭，登入後的請求帶 `Authorization: Bearer <token>`。完整規格見 `/docs`。

| 用途 | 方法與路徑 |
|---|---|
| 登入／換發／登出 | `POST /auth/login`、`POST /auth/refresh`、`POST /auth/logout` |
| 專案 | `GET /projects/`、`POST /projects/`、`GET /projects/{p}` |
| 專案成員 | `GET`、`POST /projects/{p}/members`、`DELETE /projects/{p}/members/{user_id}` |
| 上傳新版 | `POST /projects/{p}/versions/upload/init` → `POST …/versions/{v}/upload/chunk`（逐塊）→ `POST …/upload/complete` → `GET …/upload/status/{job_id}` |
| 版本 | `GET /projects/{p}/versions`、`GET …/versions/{v}`、`GET …/versions/{v}/file-url` |
| 定點意見 | `GET`、`POST …/versions/{v}/feedbacks`、`PUT`、`DELETE …/feedbacks/{feedback_id}` |
| 版本關聯 | `GET`、`POST …/versions/{v}/references` |
| 簽核鎖版 | `POST …/versions/{v}/lock`（理由＋確認密碼） |
| 追溯 | `GET …/versions/{v}/traceability` |
| 檔案、留言、時間線 | `GET /projects/{p}/files`、`/comments`、`/events` |

主要錯誤碼：`401` 未登入或密碼錯誤、`403` 沒有權限、`409` 版本已鎖定或關聯重複、`422` 輸入格式錯誤。

## 11. 資料表

| 資料表 | 內容 |
|---|---|
| `users` | email、bcrypt 雜湊密碼、角色 |
| `projects`、`user_project_mappings` | 專案；使用者與專案多對多，記錄權限等級 |
| `model_versions` | 版本號、檔案雜湊、體積、網格是否封閉、狀態（uploading／draft／locked）、簽核人、時間、理由 |
| `feedbacks` | 所屬版本、提出者、內容、XYZ 座標、狀態、提出時間 |
| `reference_edges` | 新版 → 父版本，或新版 → 它回應的意見 |
| `events` | 每個操作的類型、操作者、時間，供時間線使用 |

## 12. 常見問題

| 狀況 | 處理方式 |
|---|---|
| 啟動時說連接埠已被使用 | 關閉占用 18080 或 19010 的程式，或修改 `docker-compose.ms3.yml` 的 `ports` |
| 第一次建置很久 | 正常，MinIO 需要從官方原始碼編譯 |
| 服務沒有就緒 | `docker compose -f docker-compose.ms3.yml ps` 看狀態，`… logs backend worker minio db` 看錯誤 |
| 上傳卡在「背景處理已排程」 | 確認 `worker` 容器在執行：`… logs worker` |
| 3D 模型載入不出來 | 確認 19010 連接埠可連線；檔案網址由後端產生，有效 15 分鐘，重新整理頁面即可 |
| 想回到初始示範資料 | `docker compose -f docker-compose.ms3.yml down -v`，重新啟動後再執行 `seed_demo.py` |

MinIO 官方已不再提供社群版映像，所以 `docker/minio.Dockerfile` 從官方固定版本（RELEASE.2025-04-22）原始碼建置，並驗證下載檔案的 SHA-256。其他映像都固定版本，確保每次建置結果相同。

## 13. 已知限制

- 公開示範站使用 Railway 免費試用額度（30 天或 US$5），到期服務會停止；公開環境尚未用 pytest 完整跑過，只確認過網站、示範資料建立與檔案轉送。
- 手機只以模擬器測試過（iPhone 13、降速網路，約 2.7 秒載入模型），尚未用實機與 5–10 MB 的大型模型測試。
- 沒有通知功能：工程師上傳新版後，醫師仍需透過其他管道得知。
- 簽核是設計紀錄輔助，不是具法律效力的電子簽章，也不是醫材品質系統認證。
- 合作企業試用尚未完成，詳見期末報告第 5 章。
- 程式庫中還有早期的公開官網頁面（`/showcase`、`/catalog`、`/order`、`/join-us`）與 AI 問答 API，不屬於本專題驗證的範圍：首頁不再連到它們，AI 問答需要設定 `OPENAI_API_KEY` 才會運作，LINE Bot 沒有實作。

## 14. 團隊

| 成員 | 角色 | 負責 |
|---|---|---|
| 杜柏寬 | PM | 需求整理、合作企業聯繫、範圍與時程、試用安排 |
| 周緯倫 | 前端 | React 介面、3D 檢視與定點標註、溯源圖、手機版面 |
| 顧懷允 | 後端 | FastAPI、資料庫與權限、分塊上傳與背景處理、鎖版保護 |
| 周世倫 | QA／QC | 測試案例、自動測試、缺陷追蹤 |

## 15. 相關文件

- [docs/DEMO.md](docs/DEMO.md)：現場 Demo 腳本
- [docs/DEPLOY.md](docs/DEPLOY.md)：部署到 Railway 公開網址（含 Watch Paths、環境變數與示範資料）
- [docs/MS3.md](docs/MS3.md)：整合環境與測試說明
- [docs/MS3_PROVENANCE.txt](docs/MS3_PROVENANCE.txt)：程式來源與修改紀錄
- 期末書面報告與簡報：另行繳交至 NTU COOL
