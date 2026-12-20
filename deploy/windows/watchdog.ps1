# CodeLens Windows 看门狗 —— 由「CodeLens-Watchdog」计划任务每 2 分钟调用一次。
# 探活失败就用计划任务把对应服务停掉再拉起（不按进程名乱杀，避免误伤别的 node）。
# 日志写 <repo>/watchdog.log。
$ErrorActionPreference = 'SilentlyContinue'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$WLog = Join-Path $Root 'watchdog.log'

# 端口从 server\.env 读（没有就 8789）
$Port = 8789
$envFile = Join-Path $Root 'server\.env'
if (Test-Path $envFile) {
  $line = Select-String -Path $envFile -Pattern '^PORT=(.+)$' | Select-Object -First 1
  if ($line) { $Port = [int]$line.Matches[0].Groups[1].Value.Trim() }
}

function Write-WLog([string]$msg) {
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  Add-Content -Path $WLog -Value "[watchdog] $ts $msg" -Encoding UTF8
}

function Test-Http([string]$url) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri $url
    return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
  } catch { return $false }
}

function Restart-Task([string]$name) {
  & schtasks.exe /End /TN $name 2>$null | Out-Null
  Start-Sleep -Milliseconds 800
  & schtasks.exe /Run /TN $name 2>$null | Out-Null
}

# 1) 主服务：/api/health（含 db/sandbox/mcp 读数）
if (-not (Test-Http "http://127.0.0.1:$Port/api/health")) {
  Write-WLog "health down (127.0.0.1:$Port) -> restart CodeLens-Main"
  Restart-Task 'CodeLens-Main'
  Start-Sleep -Seconds 6
  if (Test-Http "http://127.0.0.1:$Port/api/health") { Write-WLog 'main restarted OK' }
  else { Write-WLog 'main restart FAILED (see codelens.log)' }
}

# 2) 推演后端：/evo/api/overview 由主服务反代，探 5174 是否活着以决定要不要重启
$evoPort = 5174
$evoUp = Test-Http "http://127.0.0.1:$evoPort/api/overview"
if (-not $evoUp -and (Test-Http "http://127.0.0.1:$Port/api/health")) {
  Write-WLog "evo api down (127.0.0.1:$evoPort) -> restart CodeLens-Evo"
  Restart-Task 'CodeLens-Evo'
  Start-Sleep -Seconds 5
  if (Test-Http "http://127.0.0.1:$evoPort/api/overview") { Write-WLog 'evo restarted OK' }
  else { Write-WLog 'evo restart FAILED (see evo.log)' }
}
exit 0
