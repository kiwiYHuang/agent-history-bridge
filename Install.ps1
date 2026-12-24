$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  Write-Error 'Node.js 24+ required. 请安装 Node.js 24 或以上版本。'
  exit 1
}
& $NodeCmd.Source (Join-Path $ScriptDir 'install.mjs') @args
exit $LASTEXITCODE
