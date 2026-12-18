# MS3 整合版：本機執行與測試

這份設定把前端（React + Three.js）、後端（FastAPI）、MySQL、MinIO、Redis／RQ worker 一起跑起來，前端由後端同一個網址提供。
原本的 `docker-compose.yml`（開發用）沒有更動；MS3 整合版用 `docker-compose.ms3.yml`。

## 啟動

需求：Docker Desktop，以及沒被占用的連接埠 18080、19010。第一次建置需要編譯 MinIO，會花一些時間。

```bash
docker compose -f docker-compose.ms3.yml build
docker compose -f docker-compose.ms3.yml up -d --wait --wait-timeout 240
```

Windows 可直接執行 `./start-ms3.ps1`。啟動後開啟 <http://127.0.0.1:18080/login>。

測試帳號（僅限本機示範，密碼皆為 `MS3-demo-only-2026`）：

| 角色 | 帳號 |
|---|---|
| 管理員 | admin@ms3.example |
| 醫師 | doctor@ms3.example |
| 工程師 | engineer@ms3.example |
| 廠商 | vendor@ms3.example |

## 自動測試

```bash
docker compose -f docker-compose.ms3.yml exec -T backend python -m pytest \
  delivery_tests/test_upload_chain.py delivery_tests/regression.py tests/test_feedback_review.py -v
```

Windows 可執行 `./test-ms3.ps1`。預期 25 passed（10 項上傳鏈整合測試、13 項回歸測試、2 項回饋測試）。MS3 的 TC18（鎖版後回饋不可修改）已改為通過。期末新增：非封閉網格標示（TC21）、鎖版後禁止新增回饋（TC22）、鎖版後禁止新增關聯（TC23）、關聯規則（TC24）、API 時間帶 UTC 標記（TC25）、同網址檔案連結（TC26）。（TC15–TC20 是 MS3 的瀏覽器操作測試編號。）
測試會建立名稱為「MS3 integration」的合成專案，不會清除既有資料。
`tests/sample-tetrahedron.stl` 是測試用四面體（邊長 10 mm，理論體積 1000/6 mm³）。

## 與原本設定的差異

- MinIO 官方已不再提供社群版映像，`docker-compose.ms3.yml` 改從官方固定版本原始碼建置（見 `docker/minio.Dockerfile`）。
- 其他映像都固定版本（digest），避免每次抓到不同版本。
- 後端以 `delivery_app.py` 同時提供 API 與前端建置結果。
- `seed_ms3.py` 只建立四個測試帳號與一種測試材料，不預先建立任何版本。

## 排錯與停止

```bash
docker compose -f docker-compose.ms3.yml ps
docker compose -f docker-compose.ms3.yml logs backend worker minio db
docker compose -f docker-compose.ms3.yml stop   # 停止並保留資料
```

來源與修改紀錄見 `docs/MS3_PROVENANCE.txt`。
