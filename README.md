# 睿程醫材 3D 協作平台

Web APP 開發期末專題，第 B 組。合作對象：睿程生醫（醫療器材）。

工程師上傳 3D 模型（STL），醫師直接在模型上標註意見，確認後簽核鎖定；每一版為什麼改、回應了哪些意見、誰在什麼時候同意，都留在同一個專案裡。

## 快速開始（Windows + Docker Desktop）

```powershell
./start-ms3.ps1                                                     # 建置並啟動所有服務
docker compose -f docker-compose.ms3.yml exec backend python seed_demo.py   # 建立示範專案（第一次執行一次即可）
```

開啟 <http://127.0.0.1:18080/login>。示範帳號密碼皆為 `Demo-2026!`：

| 角色 | 帳號 |
|---|---|
| 管理員 | chen.admin@demo.example |
| 醫師 | dr.lin@demo.example、dr.huang@demo.example |
| 工程師 | eng.wang@demo.example、eng.li@demo.example |
| 廠商 | vendor.hongda@demo.example |

所有示範資料都是合成的，不含病患資料或企業未公開的設計。

- 現場 Demo 步驟：[docs/DEMO.md](docs/DEMO.md)
- 自動測試（24 項）：`./test-ms3.ps1`，說明見 [docs/MS3.md](docs/MS3.md)

## 目錄

- `backend/`：FastAPI 後端（登入權限、專案、分塊上傳、3D 回饋、簽核鎖版、溯源 API）與 RQ worker
- `frontend/`：React + Three.js 前端，由後端同一個網址提供
- `tests/`：完整環境整合測試與回歸測試
- `docker-compose.ms3.yml`：整合版（前後端 + MySQL + MinIO + Redis／RQ）
- `docker-compose.yml`：後端開發用服務編排

## 系統架構

```
瀏覽器（React・Three.js）
   │  /api/v1
FastAPI ──── MySQL（使用者、專案、版本、回饋、簽核、事件）
   │   └──── MinIO（STL 檔案，簽名網址供瀏覽器直接下載）
Redis 佇列 ── RQ Worker（組檔、驗證 SHA-256、計算體積、檢查網格是否封閉）
```
