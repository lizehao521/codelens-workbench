#Requires -Version 5.1
<#
.SYNOPSIS
  CodeLens Windows 开机自启安装器（计划任务）。

.DESCRIPTION
  三个计划任务：
    CodeLens-Evo       推演后端 :5174（仅本机）
    CodeLens-Main      单入口 :8789（/、/evo/、/rsi）
    CodeLens-Watchdog  每 2 分钟探活，失败自动重启对应任务

  同时：缺构建产物时按 -Build 自动 npm ci + build；缺 server\.env 时按本机路径生成。

.EXAMPLE
  # 管理员 PowerShell
  powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Build
  powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -DryRun
  powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Uninstall
#>
param(
  [switch]$Build,
  [switch]$Uninstall,
  [switch]$AtLogon,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$RepoFwd = $Repo -replace '\\', '/'
$UnitsDir = $PSScriptRoot

function Fail([string]$msg) { Write-Host "错误：$msg" -ForegroundColor Red; exit 1 }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

# ── 卸载 ─────────────────────────────────────────────────────
if ($Uninstall) {
  if (-not $isAdmin -and -not $DryRun) { Fail '卸载计划任务需要管理员 PowerShell。' }
  foreach ($t in 'CodeLens-Watchdog', 'CodeLens-Main', 'CodeLens-Evo') {
    if ($DryRun) { Write-Host "[dry-run] schtasks /Delete /TN $t /F" }
    else { & schtasks.exe /Delete /TN $t /F 2>$null | Out-Null }
  }
  foreach ($f in 'launch-main.cmd', 'launch-evo.cmd', 'launch-watchdog.cmd') {
    $p = Join-Path $UnitsDir $f
    if (Test-Path $p) { if ($DryRun) { Write-Host "[dry-run] rm $p" } else { Remove-Item $p -Force } }
  }
  Write-Host '已卸载 CodeLens 自启任务（数据目录未动）。'
  exit 0
}

if (-not $isAdmin -and -not $DryRun) { Fail '请用管理员 PowerShell 运行（或加 -DryRun 预览）。' }

# ── 1. Node ≥ 22.5 ──────────────────────────────────────────
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$Node = if ($nodeCmd) { $nodeCmd.Source } else { $null }
if (-not $Node) { Fail '找不到 node。请安装 Node.js 22 LTS（推荐：winget install OpenJS.NodeJS.LTS），重开 PowerShell 后再试。' }
$ver = (& $Node -p "process.versions.node").Trim()
$parts = $ver.Split('.')
if ([int]$parts[0] -lt 22 -or ([int]$parts[0] -eq 22 -and [int]$parts[1] -lt 5)) {
  Fail "Node v$ver 太旧：需要 ≥ 22.5（内置 node:sqlite）。"
}
Write-Host "Node v$ver · $Node"

# ── 2. 构建产物 ─────────────────────────────────────────────
$needBuild = $false
foreach ($f in @('server\dist\app.js', 'server\dist-client\index.html',
                 'codelens-evolution-workbench\server\dist\app.js',
                 'codelens-evolution-workbench\client\dist\index.html')) {
  if (-not (Test-Path (Join-Path $Repo $f))) { $needBuild = $true }
}

function Run-Npm([string]$dir, [string[]]$npmArgs) {
  Push-Location $dir
  try {
    & npm.cmd @npmArgs
    if ($LASTEXITCODE -ne 0) { Fail "npm $($npmArgs -join ' ') 失败（$dir）" }
  } finally { Pop-Location }
}

if ($Build) {
  Write-Host '== 构建 CodeLens（npm ci + build）=='
  Run-Npm (Join-Path $Repo 'server') @('ci', '--no-audit', '--no-fund'); Run-Npm (Join-Path $Repo 'server') @('run', 'build')
  Run-Npm (Join-Path $Repo 'client') @('ci', '--no-audit', '--no-fund'); Run-Npm (Join-Path $Repo 'client') @('run', 'build')
  Push-Location $Repo; try { & $Node 'scripts\prepare-dist.mjs' } finally { Pop-Location }
  Run-Npm (Join-Path $Repo 'codelens-evolution-workbench\server') @('ci', '--no-audit', '--no-fund')
  Run-Npm (Join-Path $Repo 'codelens-evolution-workbench\server') @('run', 'build')
  Run-Npm (Join-Path $Repo 'codelens-evolution-workbench\client') @('ci', '--no-audit', '--no-fund')
  Run-Npm (Join-Path $Repo 'codelens-evolution-workbench\client') @('run', 'build')
  $needBuild = $false
} elseif ($needBuild) {
  Fail '缺少构建产物。请用 -Build 运行一次：powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Build'
}

# ── 3. server\.env（不存在则生成）───────────────────────────
$envFile = Join-Path $Repo 'server\.env'
if (-not (Test-Path $envFile)) {
  $secretBytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($secretBytes)
  $secret = ($secretBytes | ForEach-Object { $_.ToString('x2') }) -join ''
  $envText = @"
PORT=8789
HOST=127.0.0.1
NODE_ENV=production
CLIENT_DIST_DIR=$RepoFwd/server/dist-client
AGENT_DB_PATH=$RepoFwd/data/codelens.db
SANDBOX_ROOT=$RepoFwd/workspace
CHECKPOINT_ENABLED=true
AGENT_APPROVAL_SECRET=$secret
LLM_SERVER_API_KEY=
TRIAL_MODE_ENABLED=false
"@
  if ($DryRun) { Write-Host "[dry-run] 将生成 $envFile" ; Write-Host $envText }
  else {
    New-Item -ItemType Directory -Force -Path (Join-Path $Repo 'data'), (Join-Path $Repo 'workspace') | Out-Null
    Set-Content -Path $envFile -Value $envText -Encoding ASCII
    Write-Host "已生成 $envFile"
  }
}

# ── 4. 启动器（cmd 负责工作目录 + 绝对 node 路径 + 日志）────
# 计划任务的 /TR 直接指向 .cmd 文件：避免把带引号的命令行塞进 schtasks 参数
# （仓库路径带空格时最容易在这一步翻车）。
$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$launchMain = "@echo off`r`ncd /d `"$Repo\server`"`r`n`"$Node`" --disable-warning=ExperimentalWarning dist/app.js >> `"$Repo\codelens.log`" 2>&1`r`n"
$launchEvo  = "@echo off`r`ncd /d `"$Repo\codelens-evolution-workbench\server`"`r`n`"$Node`" --disable-warning=ExperimentalWarning dist/app.js >> `"$Repo\evo.log`" 2>&1`r`n"
$launchWd   = "@echo off`r`n`"$psExe`" -NoProfile -ExecutionPolicy Bypass -File `"$UnitsDir\watchdog.ps1`"`r`n"
if ($DryRun) {
  Write-Host "[dry-run] 将写 $UnitsDir\launch-{main,evo,watchdog}.cmd："
  Write-Host $launchMain
  Write-Host $launchEvo
  Write-Host $launchWd
} else {
  Set-Content -Path (Join-Path $UnitsDir 'launch-main.cmd') -Value $launchMain -Encoding ASCII
  Set-Content -Path (Join-Path $UnitsDir 'launch-evo.cmd') -Value $launchEvo -Encoding ASCII
  Set-Content -Path (Join-Path $UnitsDir 'launch-watchdog.cmd') -Value $launchWd -Encoding ASCII
}

# ── 5. 注册计划任务 ─────────────────────────────────────────
$trigger = if ($AtLogon) { 'ONLOGON' } else { 'ONSTART' }
$userArgs = if ($AtLogon) { @() } else { @('/RU', 'SYSTEM') }   # 登录触发=当前用户；开机触发=SYSTEM
$mainCmd = Join-Path $UnitsDir 'launch-main.cmd'
$evoCmd  = Join-Path $UnitsDir 'launch-evo.cmd'
$wdCmd   = Join-Path $UnitsDir 'launch-watchdog.cmd'

$tasks = @(
  @{ Name = 'CodeLens-Evo'; Cmd = $evoCmd; Schedule = $trigger },
  @{ Name = 'CodeLens-Main'; Cmd = $mainCmd; Schedule = $trigger },
  @{ Name = 'CodeLens-Watchdog'; Cmd = $wdCmd; Schedule = 'MINUTE' }
)

foreach ($t in $tasks) {
  $args1 = @('/Create', '/TN', $t.Name, '/TR', $t.Cmd, '/RL', 'HIGHEST', '/F')
  if ($t.Schedule -eq 'MINUTE') {
    $args1 += @('/SC', 'MINUTE', '/MO', '2')
    if (-not $AtLogon) { $args1 += @('/RU', 'SYSTEM') }
  } else {
    $args1 += @('/SC', $t.Schedule)
    $args1 += $userArgs
  }
  if ($DryRun) {
    Write-Host ("[dry-run] schtasks.exe " + ($args1 -join ' '))
  } else {
    & schtasks.exe @args1 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "注册计划任务 $($t.Name) 失败（schtasks 退出码 $LASTEXITCODE）" }
  }
}

if (-not $DryRun) {
  # 先起推演后端，再起主服务（主服务启动时会连它）
  & schtasks.exe /Run /TN 'CodeLens-Evo' | Out-Null
  Start-Sleep -Seconds 3
  & schtasks.exe /Run /TN 'CodeLens-Main' | Out-Null
  Start-Sleep -Seconds 4
  Write-Host ''
  Write-Host "完成：开机自启已注册（触发器 $trigger，任务代码为 SYSTEM/最高权限）。"
} else {
  Write-Host ''
  Write-Host '[dry-run] 未做任何改动。'
}
Write-Host '  入口：http://127.0.0.1:8789/   （/evo/ 推演工作台，/rsi RSI 看板）'
Write-Host "  日志：Get-Content '$Repo\codelens.log' -Wait   /   '$Repo\evo.log'"
Write-Host '  状态：schtasks /Query /TN CodeLens-Main /V /FO LIST'
Write-Host '  停用：管理员 PowerShell 执行 install-autostart.ps1 -Uninstall'
