# 部署到 Railway（公開網址）

雲端版和本機 Docker 版是同一份程式碼，差別只在設定：檔案改由網站本身轉送（`FILE_DELIVERY=proxy`），所以只需要公開一個網址。

## 服務

| 服務 | 來源 | 設定檔（Settings › Config-as-code） | 其他 |
|---|---|---|---|
| MySQL | Railway 的 MySQL 範本 | — | — |
| Redis | Railway 的 Redis 範本 | — | — |
| minio | 這個 GitHub 程式庫 | `deploy/railway/minio.json` | 掛一個 Volume 在 `/data` |
| backend | 這個 GitHub 程式庫 | `deploy/railway/backend.json` | Networking › Generate Domain，連接埠 8080（或 Railway 給的 PORT） |
| worker | 這個 GitHub 程式庫 | `deploy/railway/worker.json` | 不需要網址 |

## 環境變數

**minio**

```
MINIO_ROOT_USER=<自訂帳號>
MINIO_ROOT_PASSWORD=<自訂 16 字元以上密碼>
```

**backend 與 worker**（兩者相同；`${{...}}` 是 Railway 的變數參照）

```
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
```

公開網站**不要**沿用 README 裡的本機密碼，否則任何人都能用管理員登入。新密碼只私下給老師與試用者。

## 建立示範資料

backend 部署成功後，在 backend 服務的 Shell（或 `railway ssh`）執行一次：

```
DEMO_API=http://127.0.0.1:${PORT:-8080}/api/v1 python seed_demo.py
```

## 費用

Railway 新帳號有試用額度；之後 Hobby 方案每月 US$5（含 US$5 用量）。這五個服務在示範的使用量下，大致落在這個範圍內，實際以 Railway 帳單為準。
