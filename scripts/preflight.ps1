$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host 'DocCRM M0 环境预检' -ForegroundColor Cyan
Write-Host ''

foreach ($command in @('node', 'pnpm', 'git')) {
  $found = Get-Command $command -ErrorAction SilentlyContinue
  if ($found) {
    $version = & $command --version
    Write-Host "PASS $command $version" -ForegroundColor Green
  }
  else {
    Write-Host "FAIL 未找到 $command" -ForegroundColor Red
  }
}

$envFile = Join-Path $RepoRoot '.env'
if (Test-Path -LiteralPath $envFile) {
  Write-Host 'PASS 根目录 .env 存在' -ForegroundColor Green
}
else {
  Write-Host 'FAIL 根目录 .env 不存在，请复制 .env.example 并填写' -ForegroundColor Red
}

if (Test-Path -LiteralPath (Join-Path $RepoRoot 'infra\docker\.env')) {
  Write-Host 'PASS infra/docker/.env 存在' -ForegroundColor Green
}
else {
  Write-Host 'FAIL infra/docker/.env 不存在' -ForegroundColor Red
}

Write-Host ''
foreach ($port in 3306, 6379, 6380) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $client.Connect('127.0.0.1', $port)
    Write-Host "PASS 127.0.0.1:$port 可连接" -ForegroundColor Green
  }
  catch {
    Write-Host "FAIL 127.0.0.1:$port 不可连接（MySQL 服务 / WSL2 基础设施）" -ForegroundColor Red
  }
  finally {
    $client.Dispose()
  }
}
