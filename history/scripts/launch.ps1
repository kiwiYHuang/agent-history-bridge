$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CliPath = Join-Path $ScriptDir 'cli.mjs'
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  Write-Error 'Node.js 24+ required. 请安装 Node.js 24 或以上版本。'
  exit 1
}
$major = [int]((& $NodeCmd.Source -p 'process.versions.node.split(".")[0]') -join '').Trim()
if ($major -lt 24) {
  Write-Error "Node.js 24+ required (found v$major). 请升级 Node.js 至 24 或以上版本。"
  exit 1
}
& $NodeCmd.Source $CliPath @args
exit $LASTEXITCODE
