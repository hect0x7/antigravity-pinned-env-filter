$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'scripts\install.mjs'
& node $scriptPath @args
exit $LASTEXITCODE
