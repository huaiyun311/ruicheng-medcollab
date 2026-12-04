# ruicheng-medcollab

睿程醫材 3D 協作平台（Web APP 開發期末專案 第 B 組）。

- `backend/`：FastAPI 後端（版本、分塊上傳、3D 回饋、簽核鎖版、溯源 API）
- `frontend/`：React + Three.js 前端
- `docker-compose.yml`：後端開發用服務編排
- `docker-compose.ms3.yml`：MS3 整合版（前後端 + MySQL + MinIO + Redis／RQ），執行與測試方式見 [docs/MS3.md](docs/MS3.md)
