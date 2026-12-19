param(
  [switch]$SkipHealthWait
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$drive = $RepoRoot.Substring(0, 1).ToLowerInvariant()
$WslRepo = "/mnt/$drive" + $RepoRoot.Substring(2).Replace('\', '/')
$ComposeDir = "$WslRepo/infra/docker"

if (-not (Test-Path (Join-Path $RepoRoot 'infra\docker\.env'))) {
  throw 'infra/docker/.env 不存在。请先复制 infra/docker/.env.example 并填写 REDIS_PASSWORD / FALKORDB_PASSWORD。'
}

$keeper = Get-CimInstance Win32_Process -Filter "Name = 'wsl.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match '-d\s+Ubuntu\s+--\s+sleep\s+infinity' } | Select-Object -First 1
if (-not $keeper) {
  Start-Process -FilePath wsl.exe -ArgumentList @('-d', 'Ubuntu', '--', 'sleep', 'infinity') -WindowStyle Hidden | Out-Null
}
Write-Host '启动 WSL2 Docker 基础设施...' -ForegroundColor Cyan
wsl -d Ubuntu -- bash -lc "cd '$ComposeDir' && docker compose --env-file .env up -d"

if (-not $SkipHealthWait) {
  Write-Host '等待服务健康检查...' -ForegroundColor Cyan
  $deadline = (Get-Date).AddSeconds(90)
  $healthy = $false

  while ((Get-Date) -lt $deadline) {
    $redis = (wsl -d Ubuntu -- docker inspect -f '{{.State.Health.Status}}' doccrm-redis 2>$null).Trim()
    $falkor = (wsl -d Ubuntu -- docker inspect -f '{{.State.Health.Status}}' doccrm-falkordb 2>$null).Trim()

    if ($redis -eq 'healthy' -and $falkor -eq 'healthy') {
      $healthy = $true
      break
    }

    Start-Sleep -Seconds 2
  }

  if (-not $healthy) {
    throw '基础设施未能进入 healthy 状态，请运行 pnpm infra:logs 查看日志。'
  }
}

Write-Host ''
Write-Host '容器状态:' -ForegroundColor Green
wsl -d Ubuntu -- bash -lc "cd '$ComposeDir' && docker compose --env-file .env ps"

Write-Host ''
Write-Host 'Windows -> WSL2 端口检查:' -ForegroundColor Green
foreach ($port in 6379, 6380) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $client.Connect('127.0.0.1', $port)
    Write-Host "  PASS 127.0.0.1:$port" -ForegroundColor Green
  }
  catch {
    $wslIp = (wsl -d Ubuntu -- hostname -I).Trim().Split(' ')[0]
    Write-Warning "  127.0.0.1:$port 暂不可达。可改用 WSL2 IP $wslIp（WSL 空闲退出后 localhost 转发会重建，重试即可）。"
  }
  finally {
    $client.Dispose()
  }
}
