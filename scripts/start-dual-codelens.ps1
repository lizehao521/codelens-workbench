$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = Join-Path $root 'server'
$workspace = Join-Path $server 'workspace'
New-Item -ItemType Directory -Force -Path $workspace | Out-Null
$instance = Join-Path $PSScriptRoot 'start-codelens-instance.ps1'

$common = @('-NoExit', '-ExecutionPolicy', 'Bypass', '-File', $instance)
$dbA = Join-Path $server 'data\codelens.db'
$dbB = Join-Path $server 'data\codelens-b.db'

# 实例级隔离（2026-12-29 修订 v2）：A/B 各一份独立 git worktree 源码副本（分支 rsi-a / rsi-b），
# 沙箱根指向 **worktree 根**（不是 \server）——否则任务书 §16.2 白名单里的 docs/、scripts/
# 全落在沙箱外（R124-C1/R126 探针事故的根路径同族），写不进轮次记录。两边仍互不踩。
$desktop = Split-Path $root -Parent
$wtA = Join-Path $desktop 'codelens-wt-a'
$wtB = Join-Path $desktop 'codelens-wt-b'

$argsA = $common + @('-Port', '8080', '-Model', 'qwenwork/deepseek-flash', '-DbPath', $dbA, '-SandboxRoot', $wtA)
$argsB = $common + @('-Port', '8081', '-Model', 'capy/particle/particle-1', '-DbPath', $dbB, '-SandboxRoot', $wtB)

Start-Process -FilePath 'powershell.exe' -ArgumentList $argsA -WorkingDirectory $root
Start-Process -FilePath 'powershell.exe' -ArgumentList $argsB -WorkingDirectory $root
Write-Host '[Codelens] dual windows launched: 8080=qwenwork/deepseek-flash (A, wt-a), 8081=capy/particle/particle-1 (B, wt-b)'

