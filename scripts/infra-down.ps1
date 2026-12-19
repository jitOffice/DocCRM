$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$drive = $RepoRoot.Substring(0, 1).ToLowerInvariant()
$WslRepo = "/mnt/$drive" + $RepoRoot.Substring(2).Replace('\', '/')
$ComposeDir = "$WslRepo/infra/docker"

Write-Host '停止 WSL2 Docker 基础设施（保留命名卷数据）...' -ForegroundColor Cyan
wsl -d Ubuntu -- bash -lc "cd '$ComposeDir' && docker compose --env-file .env down"
Write-Host '容器已停止；doccrm_redis_data 与 doccrm_falkordb_data 未被删除。' -ForegroundColor Green
