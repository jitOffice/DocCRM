$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$previousDb = $env:DB_DATABASE
try {
  $env:DB_DATABASE = 'doccrm_migration_test'
  Push-Location $RepoRoot
  try {
    pnpm --filter @doccrm/api exec ts-node src/database/verify-migrations.ts
    if ($LASTEXITCODE -ne 0) { throw 'Migration roundtrip failed' }
  } finally { Pop-Location }
} finally {
  if ($null -eq $previousDb) { Remove-Item Env:DB_DATABASE -ErrorAction SilentlyContinue } else { $env:DB_DATABASE = $previousDb }
}
