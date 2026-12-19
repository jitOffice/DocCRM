param(
  [switch]$WithIntegration
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot

function Invoke-Step([string]$Label, [scriptblock]$Action) {
  Write-Host ''
  Write-Host "==> $Label" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL: $Label (exit code $LASTEXITCODE)" -ForegroundColor Red
    exit $LASTEXITCODE
  }
  Write-Host "PASS: $Label" -ForegroundColor Green
}

Push-Location $RepoRoot
try {
  Invoke-Step 'pnpm install --frozen-lockfile' { pnpm install --frozen-lockfile }
  Invoke-Step 'Prettier check' { pnpm format:check }
  Invoke-Step 'ESLint' { pnpm lint }
  Invoke-Step 'TypeScript' { pnpm typecheck }
  Invoke-Step 'Unit tests' { pnpm test }
  Invoke-Step 'Production build' { pnpm build }
  Invoke-Step 'Dependency security scan' { pnpm security:audit }

  if ($WithIntegration) {
    Invoke-Step 'Integration tests (MySQL + Redis + FalkorDB)' { pnpm test:integration }
    Invoke-Step 'Migration up/down/up verification' { & (Join-Path $RepoRoot 'scripts\verify-migrations.ps1') }
  }
}
finally {
  Pop-Location
}

Write-Host ''
Write-Host 'CI 流程完成。' -ForegroundColor Green
