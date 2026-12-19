$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$drive = $RepoRoot.Substring(0, 1).ToLowerInvariant()
$WslRepo = "/mnt/$drive" + $RepoRoot.Substring(2).Replace('\', '/')

Write-Host '执行 Redis / FalkorDB 连接、查询、重启持久性与 Windows 连通性验证...' -ForegroundColor Cyan
wsl -d Ubuntu -- bash "$WslRepo/scripts/infra-verify.sh"

Write-Host ''
Write-Host 'Windows -> WSL2 端口检查:' -ForegroundColor Green
foreach ($port in 6379, 6380) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $client.Connect('127.0.0.1', $port)
    Write-Host "  PASS 127.0.0.1:$port" -ForegroundColor Green
  }
  catch {
    throw "Windows 无法连接 127.0.0.1:$port。请确认 WSL 未空闲退出，并重新运行 pnpm infra:up。"
  }
  finally {
    $client.Dispose()
  }
}
