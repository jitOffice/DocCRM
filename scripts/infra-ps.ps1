$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$drive = $RepoRoot.Substring(0, 1).ToLowerInvariant()
$WslRepo = "/mnt/$drive" + $RepoRoot.Substring(2).Replace('\', '/')
$ComposeDir = "$WslRepo/infra/docker"

wsl -d Ubuntu -- bash -lc "cd '$ComposeDir' && docker compose --env-file .env ps"
Write-Host ''
wsl -d Ubuntu -- bash -lc "docker volume ls --filter name=doccrm_"
