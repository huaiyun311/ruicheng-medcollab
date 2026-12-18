# 部署到 Railway（公開網址）

雲端版和本機 Docker 版是同一份程式碼，差別只在設定：檔案改由網站本身轉送（`FILE_DELIVERY=proxy`），所以只需要公開一個網址。

## 服務

| 服務 | 來源 | 其他 |
|---|---|---|
| MySQL | Railway 的 MySQL 範本 | — |
| Redis | Railway 的 Redis 範本 | — |
| minio | 這個 GitHub 程式庫 | 掛一個 Volume 在 `/data` |
| backend | 這個 GitHub 程式庫 | Networking › Generate Domain；同一個容器裡也執行背景 worker，省下一個服務 |

Railway 新建的服務已經不能用 Config-as-code，所以兩個程式庫服務要手動設定：

- **Dockerfile**：用環境變數 `RAILWAY_DOCKERFILE_PATH` 指定（見下方）。
- **Start Command**（Settings › Deploy › Custom Start Command）：照抄 `deploy/railway/minio.json` 與 `deploy/railway/backend.json` 裡的 `startCommand`。
- **Watch Paths**（Settings › Build）：minio 只填 `/docker/minio.Dockerfile`；backend 填 `/backend/**`、`/frontend/**`、`/tests/**`、`/docker/backend.Dockerfile`。只改文件（docs、README）時兩個服務都不會重建，可以省下免費額度。

## 環境變數

**minio**

```
RAILWAY_DOCKERFILE_PATH=docker/minio.Dockerfile
MINIO_ROOT_USER=<自訂帳號>
MINIO_ROOT_PASSWORD=<自訂 16 字元以上密碼>
```

**backend**（`${{...}}` 是 Railway 的變數參照）

```
RAILWAY_DOCKERFILE_PATH=docker/backend.Dockerfile
MYSQL_HOST=${{MySQL.MYSQLHOST}}
MYSQL_PORT=${{MySQL.MYSQLPORT}}
MYSQL_USER=${{MySQL.MYSQLUSER}}
MYSQL_PASSWORD=${{MySQL.MYSQLPASSWORD}}
MYSQL_DATABASE=${{MySQL.MYSQLDATABASE}}
MYSQL_ROOT_PASSWORD=${{MySQL.MYSQL_ROOT_PASSWORD}}
REDIS_URL=${{Redis.REDIS_URL}}
MINIO_ENDPOINT=${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000
MINIO_ACCESS_KEY=${{minio.MINIO_ROOT_USER}}
MINIO_SECRET_KEY=${{minio.MINIO_ROOT_PASSWORD}}
MINIO_SECURE=false
FILE_DELIVERY=proxy
JWT_SECRET_KEY=<自訂 32 字元以上隨機字串>
JWT_ALGORITHM=HS256
MS3_DEMO_PASSWORD=<公開站的測試帳號密碼>
DEMO_PASSWORD=<公開站的示範帳號密碼>
SEED_DEMO=1
```

公開網站**不要**沿用 README 裡的本機密碼，否則任何人都能用管理員登入。新密碼只私下給老師與試用者。

## 建立示範資料

`SEED_DEMO=1` 時，backend 每次啟動約 30 秒後會在背景執行 `seed_demo.py`：先等網站與 MinIO 就緒，再用正式 API 建立 3 個示範專案。已完成的專案會略過；上次做到一半的空專案會標成刪除後重建。示範資料建好後可以把 `SEED_DEMO` 刪掉。

## 費用

使用 Railway 新帳號的免費試用：一次性 US$5 額度、30 天，不需要綁信用卡（沒有綁卡就不會被扣款）。
試用結束或額度用完後服務會停止；要繼續使用需改用免費方案（閒置休眠、每個專案最多 3 個服務）或付費方案。
四個服務（MySQL、Redis、minio、backend）在示範用量下，試用額度約可使用三週左右，實際以 Railway 的用量頁面為準。
