#Requires -Version 5.1
<#
  只注册「主服务 8789」的开机/登录自启任务（不含 evo）：
  先构建：cd server; npm run build
  用法：powershell -NoProfile -ExecutionPolicy Bypass -File deploy\windows\install-main-task.ps1
  卸载：Unregister-ScheduledTask -TaskName CodeLens-Main -Confirm:$false
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$launcher = Join-Path $PSScriptRoot 'launch-main.cmd'
if (-not (Test-Path $launcher)) { throw "缺少启动器：$launcher" }
if (-not (Test-Path (Join-Path $repo 'server\dist\app.js'))) { throw '缺少 server\dist\app.js，请先 cd server && npm run build' }

$action = New-ScheduledTaskAction -Execute $launcher -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'CodeLens-Main' -Action $action -Trigger $trigger -Settings $settings -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName 'CodeLens-Main'
Write-Host 'CodeLens-Main 已注册并启动（登录时自动运行，服务退出后最多重试 3 次）'
