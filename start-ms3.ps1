$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
docker compose -f docker-compose.ms3.yml build
if ($LASTEXITCODE -ne 0) { throw 'Image build failed' }
docker compose -f docker-compose.ms3.yml up -d --wait --wait-timeout 240
if ($LASTEXITCODE -ne 0) { throw 'Services did not become ready; run docker compose logs' }
Write-Host 'Open http://127.0.0.1:18080/login'
