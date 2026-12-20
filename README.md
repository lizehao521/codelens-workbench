# CodeLens — 本地 Agent 工作台

个人本地 Agent 工作台；单用户 / 可自托管、非多租户；BYOK（自己的 API Key，存浏览器 localStorage、服务端不落库不记日志）；不承诺团队版 / 企业版；推理成本由用户自己的 Key 承担。现行规格唯一真相源 `docs/agent/spec.md`。

## 产品定位与 BYOK

三档审批（soft/hard/two_step）、原生 function calling / ReAct 双通道、工具可见、深色 IDE 工作台、网页端（Express）+ 桌面端（Electron）。密钥安全边界 4 条：仅存浏览器 localStorage、服务端不落库、服务端不记日志、仅在请求时由前端透传。

## 快速开始

```bash
# 终端 1：后端
cd server && npm install && npx tsx src/app.ts
# 终端 2：前端（不要用 npm run dev —— tsx watch 的 isMainModule 判据会导致重复启动）
cd client && npm install && npm run dev
```

```bash
# Docker 单容器
docker build -t codelens .
docker run -d -p 8080:8080 codelens
```

```bash
# 测试
cd server && npm test
cd client && npm test
cd client && npm run test:e2e
```

CI（GitHub Actions）双 job：`server`（typecheck + 验收套件 + krsi）、`client`（tsc + vitest + ui-static + 浏览器 e2e）。

## 统一入口与 CLI

一个入口 `http://127.0.0.1:8789`：`/` 主工作台、`/evo/` 推演工作台（`/evo/api` 反代到同机 5174）、`/rsi` RSI 自回归看板。
主服务同时托管推演前端产物；推演后端由同一脚本拉起。

```bash
sh run.sh start|stop|status|restart   # 主服务 8789 + 推演后端 5174
```

终端入口 `codelens`（`bin/codelens.mjs`，`npm link` 或安装包装脚本到 PATH）：

```bash
codelens status                       # 入口/服务状态
codelens start | stop | restart
codelens health [--json]
codelens sessions [list|show|new|rm|use]
codelens ask "把 data 目录列出来"      # 终端流式跑一轮 Agent（CODELENS_API_KEY=... 或 --key）
codelens config [show|set k=v]        # ~/.config/codelens/cli.json（API Key 不落盘）
```

## 长期运行（开机自启）

放到长期开机的电脑（Node ≥ 22.5，仅本机使用）：

- **Linux（systemd）**：`sudo sh deploy/systemd/install-autostart.sh --build`
- **Windows（计划任务）**：管理员 PowerShell 执行 `powershell -ExecutionPolicy Bypass -File deploy\windows\install-autostart.ps1 -Build`（或右键 `deploy\windows\install-autostart.cmd` → 以管理员身份运行）

两者都会完成依赖安装/构建、生成 `server/.env`、注册自启（主服务 + 推演后端 + 每 2 分钟探活自愈）。
配置清单、可选开关与备份见 [deploy/systemd/README.md](deploy/systemd/README.md) / [deploy/windows/README.md](deploy/windows/README.md)。

## 环境变量（server/.env，均可空）

| 变量 | 默认 | 说明 |
|------|------|------|
| `PORT` | `8080` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址；默认仅本机（服务带高危工具与恢复码端点）。容器/局域网需显式设 `0.0.0.0` |
| `ALLOWED_ORIGINS` | 空 | CORS 白名单 |
| `LLM_SERVER_API_KEY` | 空 | 服务端兜底 Key（试用/演示模式可选） |
| `AGENT_DB_PATH` | 空 | SQLite 路径 |
| `SANDBOX_ROOT` | 空 | 沙箱根目录 |
| `AGENT_APPROVAL_SECRET` | 空 | 审批签名密钥 |
| `ADMIN_TOKEN` | 空 | 管理面（MCP/插件/检查点/沙箱授权）令牌；空 = 仅本机可访问，远程需配置 |
| `AGENT_MAX_CONCURRENT` | `3` | 单实例并行 Agent 任务上限 |
| `RETENTION_DAYS` | `0` | 数据保留天数；0 = 不按时间删除（D33） |
| `DB_MAINTENANCE_INTERVAL_HOURS` | `6` | WAL checkpoint + 空间回收间隔；0 = 关闭（D33） |
| `TRIAL_MODE_ENABLED` | 空 | 试用模式开关 |

完整表见 `docs/agent/CODELENS-MANUAL.md`。

## 架构规格

| 层 | 技术栈 |
|---|---|
| 前端 | React 19.3.1 + Vite 8.3.4 + TS 5.9 + Tailwind 4.3.3 |
| 后端 | Node 22+ + Express 5.3.0 + zod 4.6.7 + node:sqlite |
| 桌面 | Electron 45 |
| 测试 | vitest + Playwright |
| 部署 | 单容器 |

版本以 `package.json` 为准（2.78.0），四包版本由 `version-consistency` 用例守一致。

## RSI 自我演进

> 措辞边界（遵 `docs/design/产品宪法补丁.md` §5）：本节所述「自我演进 / 闭环 / 已落地」均为**内部研发旁路**的判据工程进展描述，**不构成对用户对外承诺产品具备"自我改进闭环"完整体**；对外承诺边界以本节末「关键边界」为准。

RSI 模块（`server/src/services/rsi/` 60 文件）为近三个月主线，已落地跨代判决、一致性阴影旁路（仅审计）、failure 证据落表、diff 乙/丁、CHECKPOINT_ENABLED 实跑裁定与只读回读。

**近期迭代（已投产）**：

- **长任务分解内核**：`server/src/services/plan/task-decomposer.ts` 把长任务拆成小执行单元，配套执行单元经验正例与格式契约强锁。
- **计划准入闭环（生产可用）**：从"纯函数 + 单测"升级为接进真实执行循环——`plan-admission.ts`（准入判定）/`plan.service.ts`（活跃条目派生）/`plan-write-context.ts`（从 `agent_plans` 派生写上下文）三件套；`fs.write` 携带 `planItemId` 经写闸逐条准入，无活跃计划会话自动跳过（向后兼容老会话）。
- **判据塔第 6 条 `plan.admission`**：`plan-admission-criterion.ts` 注册进 `L0_CRITERIA`（现 6 条），规则单一事实来源复用准入纯函数；canary GOOD/BAD 夹具实测判别力。`collectPlanAdmissionEvidence` 从 `agent_plans` + 本轮最后一条 `fs.write` 采集生产证据，使第 6 条在真实 run 中可复算（无证据时诚实 `unexec`，不假判、不影响 score）。
- **进化策略技能库**：`SKILL_LIBRARY_ENABLED` 开关，5 条策略技能 seed，与 RSI 判决流程搭配。
- **写权限边界**：连接器 token 只读无写权限；仓库写操作需用户 PAT，沙箱 DNS 污染 github.com 时按真实 IP 重试推送。

**调度与 MCP 现状（2026-12-19 文档对齐，只对齐描述、未动代码）**：

- **RSI 定时调度已实现并装配，但真实成功率低**：`server/src/services/rsi/scheduler.service.ts`（+ `cron.ts`、`scheduler-verdict.ts`、`config/scheduler-config.ts`、`routes/rsi-scheduler.routes.ts`），`server/src/app.ts:237-238` 在非 test 环境且未显式关闭时启动。触发方式为定时（配了 `RSI_CRON` 且解析成功按 cron 算下次，否则回退固定间隔，默认 6 小时）+ 事件触发 + 手工端点（`POST /api/v1/rsi/scheduler/trigger`、`/trigger-async`，观测 `GET /api/v1/rsi/scheduler/status`）。**边界照旧**：`scheduler_runs` 36 条历史记录按终态重判 infra 34 / failed 2 / ok 0，`ok` 假绿已修但**不代表能全自动自愈**，不要按「自动闭环」理解。
- **MCP 连接器已落地（不再是待实现项）**：`server/src/routes/mcp.routes.ts` 六端点已挂载并整组过 `managementGuard()`，`server/src/services/mcp/` 五个模块齐备。**边界不变**：**仍是 stdio only**，远程 MCP（非 stdio）不做、MCP 官方技能市场不做；未连接时对模型完全不可见（AC-12）；`sys.exec/MCP 无快照`。

**门禁读数（按测量范围与时间标注，勿混用）**：
- 历史快照（提交 `5709835` / CI #45，2026-11 口径）：231 文件 / 2332 tests 全绿、双树 tsc 0、`git diff --check` 0、行数棘轮 33/33；变异探针 2/2（仅覆盖 3 处，**非「变异体全杀」**）。此为该次提交当时的记录，非当前实测值。
- 当前可复核口径（`docs/design/产品宪法补丁.md` §8.4，2026-11-13 实测）：server `test:acceptance` 1507/1507（161 文件）、krsi 10/10、套件地板 3/3；client 136/136；e2e 14/14。变异探针 2/2 仅覆盖 3 处，**L2 语义 / L3 红队判据塔未建**。
- 两组数字测试集与时间点不同，不可直接比较或合并为「全量全绿」。最新版本号以 `package.json` 为准（2.78.0）。

**关键边界（未变，勿误读为能力升级）**：**CHECKPOINT_ENABLED 默认关闭**、**diff 丁真实代际覆盖率增量为 0**、**sys.exec/MCP 无快照**、**diffGuard.el=1 仅必要条件**、**生产库无 rsi_generation_diff 表（只读回读返回 []/null）**、**rollback/INV-2 冻结（需真实数据+人工批准+可审计，不支持自动/多代回退）**、**一致性阴影旁路与 diff 乙不构成解封**、**账本补 3 条 verified 为事实归档非能力认定**、**产品不对外承诺"自我改进闭环"完整体**、**覆盖写无写前备份（AC-04 仅要求覆盖前弹确认，未设计写前自动备份；依赖用户自行版本管理）**。里程碑 tag：`rsi-exp166-172`（c89cc71）、`rsi-exp166-172-final`（6ff42fa），收尾报告 `docs/handoff/2026-11-20/reports/rsi_pi_final_wrapup_report.html`。

## 代理手册

工具清单、沙箱、技能库、门禁、已知边界详见 `docs/agent/CODELENS-MANUAL.md`。

## OpenAPI 契约

v2.0 规范见 `docs/agent/openapi.yaml`。

## 架构详解

详见 `docs/agent/phase2-architecture-detail.md`。

## 决策记录

`docs/decisions/`（ADR-001~010）与 `agent-decisions/`（ADR-011~025）。

## 产品宪法

`docs/design/产品宪法补丁.md` §5 —— 不对外承诺"自我改进闭环"这一完整体。

## 交付归档

8 章收尾报告 `docs/handoff/2026-11-20/reports/rsi_pi_final_wrapup_report.html`；里程碑 tag `rsi-exp166-172`（c89cc71）与 `rsi-exp166-172-final`（6ff42fa）。说明：tag 为里程碑标签，非"实验"标签。
