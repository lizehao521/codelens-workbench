# CodeLens 在 Windows 上开机自动运行（计划任务）

目标：一台长期开机的 Windows 电脑，开机即起、崩溃自拉、只本机使用。不需要装任何额外服务框架（用系统自带计划任务）。

## 要求

| 项 | 要求 | 说明 |
|---|---|---|
| 系统 | Windows 10 / 11 / Server 2016+ | 自带 `schtasks` 与 PowerShell 5.1 |
| Node.js | **≥ 22.5**（推荐 22 LTS） | `winget install OpenJS.NodeJS.LTS` 或官网安装包；`node -v` 自查 |
| 磁盘 | ≥ 1.5 GB 空闲 | 依赖（client 含 Monaco/ECharts）+ 构建产物 |
| 权限 | 管理员 PowerShell | 注册开机任务（`/SC ONSTART /RU SYSTEM`）需要 |
| 网络 | 运行期**不需要外网** | 前端字体、ECharts 全部本地化 |

> Node 装在 `C:\Program Files\nodejs` 最省事；装在用户目录（nvm 等）时 SYSTEM 账户可能读不到，改用 `-AtLogon`（见下）。

## 一键安装

```powershell
# 管理员 PowerShell，进入仓库根目录
cd C:\path\to\codelens-workbench
powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Build
```

或者直接**右键 `deploy\windows\install-autostart.cmd` → 以管理员身份运行**（等价于上面的命令，首次会构建）。

脚本做的事：① 检查 Node ≥ 22.5；② `-Build` 时 `npm ci` + 构建主服务/主前端/推演后端/推演前端；③ 缺 `server\.env` 则按本机路径生成（含随机 `AGENT_APPROVAL_SECRET`）；④ 生成 `launch-main.cmd` / `launch-evo.cmd` / `launch-watchdog.cmd` 三个启动器；⑤ 注册三个计划任务并立即启动：

| 计划任务 | 作用 |
|---|---|
| `CodeLens-Evo` | 推演后端 `:5174`（独立 SQLite，自动 seed） |
| `CodeLens-Main` | 单入口 `:8789`（`/`、`/evo/`、`/rsi`） |
| `CodeLens-Watchdog` | 每 2 分钟探活：`/api/health` 或推演后端不通就重启对应任务 |

完成后：**http://127.0.0.1:8789/**（`/evo/` 推演工作台，`/rsi` RSI 看板）。

常用参数：

```powershell
# 预览将要做的事（不写文件、不注册任务）
powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -DryRun
# 不用 SYSTEM，改为「当前用户登录时」启动（Node 装在用户目录时选这个）
powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Build -AtLogon
# 卸载（只删任务和启动器，数据不动）
powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Uninstall
```

## 需要的配置（`server\.env`，脚本自动生成）

| 变量 | 值 | 为什么 |
|---|---|---|
| `PORT` / `HOST` | `8789` / `127.0.0.1` | 只本机使用；别改成 `0.0.0.0`（工具权限高） |
| `CLIENT_DIST_DIR` | `<repo>/server/dist-client` | 主前端构建产物 |
| `AGENT_DB_PATH` | `<repo>/data/codelens.db` | 会话/工具记录 SQLite |
| `SANDBOX_ROOT` | `<repo>/workspace` | Agent 工具沙箱目录 |
| `AGENT_APPROVAL_SECRET` | 随机 64 位 hex | 审批令牌签名；自动生成，不要丢 |
| `TRIAL_MODE_ENABLED` | `false` | 不用试用通道 |
| `LLM_SERVER_API_KEY` | 留空 | 服务端兜底 Key |

**模型 API Key 不需要写进服务器**：网页「设置 → Provider」里填，存浏览器 localStorage，服务端不落库。CLI 用 `set CODELENS_API_KEY=...`。

可选开关（写进 `server\.env` 后重启任务）：`RSI_SCHEDULER_ENABLED=false`、`ROUTINE_SCHEDULER_ENABLED=false`、`STALE_RUN_SWEEPER_ENABLED=false`、`CHECKPOINT_ENABLED=false`。

## 日常运维（PowerShell）

```powershell
schtasks /Query /TN CodeLens-Main /V /FO LIST          # 状态
schtasks /End /TN CodeLens-Main; schtasks /Run /TN CodeLens-Main   # 重启主服务
Get-Content codelens.log -Wait                          # 日志（仓库根目录）
Get-Content evo.log -Wait
Get-Content watchdog.log -Tail 20                       # 看门狗日志
```

更新代码后：`git pull` → 重新构建（`cd client; npm run build; cd ..; node scripts\prepare-dist.mjs`；推演前端同理）→ `schtasks /End /TN CodeLens-Main` 再 `/Run`（主服务与推演后端都要重启）。

## 数据与备份

| 路径 | 内容 |
|---|---|
| `data\codelens.db` | 主服务 SQLite |
| `codelens-evolution-workbench\server\data\workbench.db` | 推演工作台 SQLite |
| `workspace\` | Agent 沙箱目录 |
| `server\.env` | 配置 + 审批签名密钥 |

停掉两个计划任务后直接拷这四项即可。

## 与 Linux/systemd 版的差异

- 计划任务没有 `Restart=always`：进程崩溃后由 `CodeLens-Watchdog`（每 2 分钟）发现并拉起，所以**最多有 ~2 分钟空窗**。
- 日志是追加写到 `codelens.log` / `evo.log`（不轮转）；日志大了可以手动清空或删掉（服务会重建）。
- `-AtLogon` 模式下要等用户登录后才启动（适合把 Node 装在用户目录的情况）。
