$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'deploy-hua.mjs'
& node $scriptPath @args
exit $LASTEXITCODE
