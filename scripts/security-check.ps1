$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$failures = @()

function Add-Pass([string]$Message) {
  Write-Host "PASS $Message" -ForegroundColor Green
}

function Add-Fail([string]$Message) {
  $script:failures += $Message
  Write-Host "FAIL $Message" -ForegroundColor Red
}

Write-Host "仓库路径: $RepoRoot"
Write-Host ''

$ignored = @(& git -C $RepoRoot check-ignore .env infra/docker/.env 2>$null)
if ($ignored -contains '.env' -and $ignored -contains 'infra/docker/.env') {
  Add-Pass '.env 与 infra/docker/.env 均被 Git 忽略'
}
else {
  Add-Fail '.env 或 infra/docker/.env 未被 Git 忽略'
}

$listeners = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in 6379, 6380 }

foreach ($port in 6379, 6380) {
  $entries = @($listeners | Where-Object LocalPort -eq $port)

  if ($entries.Count -eq 0) {
    Add-Fail "端口 $port 未监听（基础设施未启动）"
    continue
  }

  $nonLoopback = @($entries | Where-Object { $_.LocalAddress -notin @('127.0.0.1', '::1') })

  if ($nonLoopback.Count -eq 0) {
    Add-Pass "Windows 端口 $port 仅监听回环地址"
  }
  else {
    Add-Fail "Windows 端口 $port 监听了非回环地址: $($nonLoopback.LocalAddress -join ', ')"
  }
}

$localIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -ExpandProperty IPAddress -Unique

foreach ($ip in $localIps) {
  foreach ($port in 6379, 6380) {
    $client = [System.Net.Sockets.TcpClient]::new()

    try {
      $task = $client.ConnectAsync($ip, $port)

      if ($task.Wait(1000) -and $client.Connected) {
        Add-Fail "数据库端口 $port 可从本机网络接口 $ip 访问"
      }
      else {
        Add-Pass "数据库端口 $port 在 $ip 上不可访问"
      }
    }
    catch {
      Add-Pass "数据库端口 $port 在 $ip 上不可访问"
    }
    finally {
      $client.Dispose()
    }
  }
}

$vite = Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction SilentlyContinue

if ($vite) {
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/__open-in-editor?file=security-check' -UseBasicParsing -TimeoutSec 5
    if ($response.StatusCode -eq 404) {
      Add-Pass 'Vite __open-in-editor 端点已阻断'
    }
    else {
      Add-Fail "Vite __open-in-editor 端点返回 $($response.StatusCode)"
    }
  }
  catch {
    $status = [int]$_.Exception.Response.StatusCode

    if ($status -eq 404) {
      Add-Pass 'Vite __open-in-editor 端点已阻断'
    }
    else {
      Add-Fail "Vite __open-in-editor 端点检查失败: HTTP $status"
    }
  }
}
else {
  Write-Host 'SKIP Vite 未运行，跳过端点检查' -ForegroundColor Yellow
}

$api = Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue

if ($api) {
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/health/live' -UseBasicParsing -TimeoutSec 5

    if ($response.Headers['X-Content-Type-Options'] -eq 'nosniff') {
      Add-Pass 'API 安全响应头已启用'
    }
    else {
      Add-Fail 'API 缺少 X-Content-Type-Options: nosniff'
    }
  }
  catch {
    Add-Fail "API 安全检查失败: $($_.Exception.Message)"
  }
}
else {
  Write-Host 'SKIP API 未运行，跳过响应头检查' -ForegroundColor Yellow
}

Write-Host ''
if ($failures.Count -gt 0) {
  Write-Host "安全检查失败项: $($failures.Count)" -ForegroundColor Red
  $failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Red }
  exit 1
}

Write-Host '安全检查全部通过。' -ForegroundColor Green
