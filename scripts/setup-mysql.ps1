param(
  [string]$RootUser = 'root',
  [string]$RootPassword = $env:MYSQL_ROOT_PASSWORD,
  [string]$DbUser,
  [string]$DbPassword,
  [string]$MysqlBin = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RepoRoot '.env'

function Read-DotEnv([string]$Path) {
  $result = @{}

  if (-not (Test-Path -LiteralPath $Path)) {
    return $result
  }

  foreach ($line in Get-Content -LiteralPath $Path) {
    $trimmed = $line.Trim()
    if ($trimmed.Length -eq 0 -or $trimmed.StartsWith('#')) {
      continue
    }

    if ($trimmed -match '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
      $value = $matches[2].Trim()
      if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $result[$matches[1]] = $value
    }
  }

  return $result
}

if ([string]::IsNullOrWhiteSpace($RootPassword)) {
  throw '缺少 MySQL root 密码。请通过 -RootPassword 或 MYSQL_ROOT_PASSWORD 提供。'
}

if (-not (Test-Path -LiteralPath $MysqlBin)) {
  $command = Get-Command mysql -ErrorAction SilentlyContinue
  if (-not $command) {
    throw "未找到 mysql 客户端：$MysqlBin"
  }
  $MysqlBin = $command.Source
}

$envValues = Read-DotEnv $EnvFile
if (-not $DbUser) {
  $DbUser = if ($envValues.ContainsKey('DB_USERNAME')) { $envValues['DB_USERNAME'] } else { 'doccrm' }
}
if (-not $DbPassword) {
  if (-not $envValues.ContainsKey('DB_PASSWORD') -or [string]::IsNullOrWhiteSpace($envValues['DB_PASSWORD'])) {
    throw '缺少数据库密码。请在 .env 中配置 DB_PASSWORD，或通过 -DbPassword 提供。'
  }
  $DbPassword = $envValues['DB_PASSWORD']
}

$escapedPassword = $DbPassword.Replace("'", "''")
$sql = @"
CREATE DATABASE IF NOT EXISTS doccrm_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS doccrm_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS doccrm_migration_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS '$DbUser'@'localhost' IDENTIFIED BY '$escapedPassword';
CREATE USER IF NOT EXISTS '$DbUser'@'127.0.0.1' IDENTIFIED BY '$escapedPassword';
ALTER USER '$DbUser'@'localhost' IDENTIFIED BY '$escapedPassword';
ALTER USER '$DbUser'@'127.0.0.1' IDENTIFIED BY '$escapedPassword';
GRANT ALL PRIVILEGES ON doccrm_dev.* TO '$DbUser'@'localhost';
GRANT ALL PRIVILEGES ON doccrm_dev.* TO '$DbUser'@'127.0.0.1';
GRANT ALL PRIVILEGES ON doccrm_test.* TO '$DbUser'@'localhost';
GRANT ALL PRIVILEGES ON doccrm_test.* TO '$DbUser'@'127.0.0.1';
GRANT ALL PRIVILEGES ON doccrm_migration_test.* TO '$DbUser'@'localhost';
GRANT ALL PRIVILEGES ON doccrm_migration_test.* TO '$DbUser'@'127.0.0.1';
FLUSH PRIVILEGES;
"@

$previousRootPassword = $env:MYSQL_PWD
try {
  $env:MYSQL_PWD = $RootPassword
  Write-Host "创建 DocCRM 数据库与专用用户 $DbUser ..." -ForegroundColor Cyan
  & $MysqlBin "-u$RootUser" -e $sql
  if ($LASTEXITCODE -ne 0) {
    throw '创建数据库失败，请检查 root 权限与密码。'
  }
}
finally {
  if ($null -eq $previousRootPassword) {
    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
  }
  else {
    $env:MYSQL_PWD = $previousRootPassword
  }
}

$previousDbPassword = $env:MYSQL_PWD
try {
  $env:MYSQL_PWD = $DbPassword
  $version = ((& $MysqlBin "-u$DbUser" -N -e 'SELECT VERSION()') -join "`n").Trim()
  & $MysqlBin "-u$DbUser" -e 'USE doccrm_dev; SELECT DATABASE();'
  if ($LASTEXITCODE -ne 0) {
    throw '专用用户连接 doccrm_dev 失败。'
  }
  Write-Host "数据库初始化完成，MySQL 版本: $version" -ForegroundColor Green
}
finally {
  if ($null -eq $previousDbPassword) {
    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
  }
  else {
    $env:MYSQL_PWD = $previousDbPassword
  }
}
