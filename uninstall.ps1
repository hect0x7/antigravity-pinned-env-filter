$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'scripts\uninstall.mjs'
& node $scriptPath @args
exit $LASTEXITCODE
