# CodeLens 在 Linux 上开机自动运行（systemd）

目标：一台长期开机的 Linux 电脑，开机即起、崩溃自拉、只本机使用。

## 要求

| 项 | 要求 | 说明 |
|---|---|---|
| 系统 | Linux + systemd | systemd 负责开机自启与 `Restart=always` |
| Node.js | **≥ 22.5**（推荐 22 LTS） | 依赖内置 `node:sqlite`；`node -v` 自查 |
| 磁盘 | ≥ 1.5 GB 空闲 | 依赖（client 含 Monaco/ECharts）+ 构建产物 |
| 网络 | 运行期**不需要外网** | 前端字体、ECharts 全部本地化；模型请求走你自己配的 Provider |
| 端口 | 8789（主）、5174（推演后端，仅本机） | 都只绑 `127.0.0.1`，无需开防火墙 |

装 Node（任选其一）：

```bash
# Ubuntu / Debian（NodeSource）
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs git
# Alpine
apk add nodejs npm git
```

## 一键安装

```bash
git clone <repo> codelens-workbench && cd codelens-workbench
sudo sh deploy/systemd/install-autostart.sh --build
```

脚本做的事：① 检查 Node ≥ 22.5；② `npm ci` + 构建主服务/主前端/推演后端/推演前端（`--build`）；③ 若缺 `server/.env` 则按本机路径生成（含随机 `AGENT_APPROVAL_SECRET`，权限 600）；④ 写入并启用三个 unit：

| unit | 作用 |
|---|---|
| `codelens-evo.service` | 推演后端 `:5174`（独立 SQLite，自动 seed） |
| `codelens-main.service` | 单入口 `:8789`（`/`、`/evo/`、`/rsi`），`Wants=codelens-evo.service` |
| `codelens-watchdog.timer` | 每 2 分钟 `curl /api/health`，不通就 `systemctl restart`（带 `WATCHDOG_USE_SYSTEMD=1`） |

完成后：**http://127.0.0.1:8789/**（`/evo/` 推演工作台，`/rsi` RSI 看板）。

不想用 root：`sh deploy/systemd/install-autostart.sh --user`（装到 `~/.config/systemd/user`，脚本会尝试 `loginctl enable-linger`）。
只想先看看会写什么：`sh deploy/systemd/install-autostart.sh --dry-run`。
卸载自启：`sudo sh deploy/systemd/install-autostart.sh --uninstall`（只删 unit，数据不动）。

## 需要的配置（都在 `server/.env`，一键脚本已自动生成）

| 变量 | 值 | 为什么 |
|---|---|---|
| `PORT` / `HOST` | `8789` / `127.0.0.1` | 只本机使用；别改成 `0.0.0.0`（工具权限高，且沙箱可写本机文件） |
| `CLIENT_DIST_DIR` | `<repo>/server/dist-client` | 主前端构建产物绝对路径 |
| `AGENT_DB_PATH` | `<repo>/data/codelens.db` | 会话/工具记录 SQLite |
| `SANDBOX_ROOT` | `<repo>/workspace` | Agent 工具的沙箱目录（fs.*、sys.exec 都在里面） |
| `AGENT_APPROVAL_SECRET` | 随机 32 字节 hex | 审批令牌签名；脚本自动生成，**不要丢**（丢了重启后旧审批失效） |
| `TRIAL_MODE_ENABLED` | `false` | 不用试用通道 |
| `LLM_SERVER_API_KEY` | 留空 | 服务端兜底 Key，留空即可 |

> 仓库换路径/换机器后：`server/.env` 里三个绝对路径要改（或删掉 `.env` 重跑一次安装脚本重新生成）。

**模型 API Key 不需要写进服务器**：BYOK 设计——在网页「设置 → Provider」里填，存在浏览器 localStorage，只在请求时透传给服务端，服务端不落库不记日志。终端 CLI 用环境变量 `CODELENS_API_KEY`。

## 可选开关（写进 `server/.env` 后 `systemctl restart codelens-main`）

- `RSI_SCHEDULER_ENABLED=false` —— 关掉每 6 小时的 RSI 自迭代调度（没有配置 LLM 上游时它会周期性记 `UPSTREAM_UNREACHABLE` 日志，无害但吵）
- `ROUTINE_SCHEDULER_ENABLED=false` —— 关掉例行任务心跳（表为空时本来就零行为）
- `STALE_RUN_SWEEPER_ENABLED=false` —— 关掉 5 分钟一次的陈旧 run 清理
- `CHECKPOINT_ENABLED=false` —— 关掉写前检查点快照（默认 `true`）

## 日常运维

```bash
systemctl status codelens-main codelens-evo codelens-watchdog.timer   # 状态
systemctl restart codelens-main codelens-evo                          # 重启
tail -f codelens.log evo.log                                          # 日志（仓库根目录）
sudo sh deploy/systemd/install-autostart.sh --uninstall               # 取消自启
```

更新代码后：`git pull` → 重新构建（`cd client && npm run build && cd .. && node scripts/prepare-dist.mjs`；推演前端同理）→ `systemctl restart codelens-main codelens-evo`。

## 数据在哪里 / 怎么备份

| 路径 | 内容 |
|---|---|
| `data/codelens.db` | 主服务 SQLite（会话、消息、工具调用、审批、RSI 账本…） |
| `codelens-evolution-workbench/server/data/workbench.db` | 推演工作台 SQLite（自动 seed 的 22 轮推演数据） |
| `workspace/` | Agent 沙箱目录（Agent 创建/修改的文件） |
| `server/.env` | 配置 + 审批签名密钥 |

备份直接拷这四项即可（SQLite 建议停服务后拷，或用 `sqlite3 .backup`）。
