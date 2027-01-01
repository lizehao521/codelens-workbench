# CodeLens — 本地 Agent 工作台

一句话：装在自己电脑上的 AI 编程助手——在浏览器里和一个能读写代码、能跑命令的 Agent 对话，用你自己的 API Key。

## 30 秒启动

```bash
npm install && npm start   # 仓库根目录：安装依赖 + 构建 + 启动，然后打开 http://127.0.0.1:8080
```

- 需要 Node ≥ 22.5；首次会安装依赖并构建前端（几分钟）。前后端分开跑见下文 [快速开始](#快速开始)，桌面端见 [docs/桌面端安装说明.md](docs/桌面端安装说明.md)。

## 边界

- **单用户**：本机一个人用，没有账号体系，不做多租户。
- **自托管**：服务跑在自己的机器上，默认只监听 `127.0.0.1`，不对外暴露。
- **BYOK**：模型调用用你自己的 API Key；Key 只存在浏览器本地，服务端不落库、不记日志、只在请求时由前端透传。
- **不承诺团队版 / 企业版**：推理成本由你自己的 Key 承担。

## 能力与定位

个人本地 Agent 工作台；单用户 / 可自托管、非多租户；BYOK（自己的 API Key，存浏览器 localStorage、服务端不落库不记日志）；不承诺团队版 / 企业版；推理成本由用户自己的 Key 承担。现行规格唯一真相源 `docs/agent/spec.md`。

四档审批（none/soft/hard/two_step）、原生 function calling / ReAct 双通道、工具可见、深色 IDE 工作台、网页端（Express）+ 桌面端（Electron）。密钥安全边界 4 条：仅存浏览器 localStorage、服务端不落库、服务端不记日志、仅在请求时由前端透传。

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
| `PORT` | `8080` | 服务端口（1-65535） |
| `HOST` | `127.0.0.1` | 监听地址；默认仅本机（服务带高危工具与恢复码端点）。容器/局域网需显式设 `0.0.0.0` |
| `NODE_ENV` | `development` | 运行环境（development / production / test）；test/VITEST 下不加载 .env |
| `ALLOWED_ORIGINS` | 空 | CORS 白名单（逗号分隔） |
| `LLM_SERVER_API_KEY` | 空 | 服务端兜底 Key（试用/演示模式可选） |
| `LLM_API_KEYS` | 空 | 失败自动切换的 API Key 池（逗号分隔，按序轮换）；空 = 不轮换 |
| `DEEP_ASSESSOR_BASE_URL` | 空 | L2 深判兜底 base URL（会话不命中时用） |
| `DEEP_ASSESSOR_MODEL` | 空 | L2 深判兜底模型 |
| `DEEP_ASSESSOR_PROVIDER` | 空 | L2 深判兜底 provider |
| `TRUST_PROXY` | 空 | 信任反向代理头（值为 true 才启用） |
| `CLIENT_DIST_DIR` | 空 | 前端构建产物目录；空 = server/dist-client |
| `AGENT_DB_PATH` | 空 | SQLite 路径；空 = server/data/codelens.db |
| `SANDBOX_ROOT` | 空 | 沙箱根目录 |
| `AGENT_APPROVAL_SECRET` | 空 | 审批签名密钥；空 = 临时开发密钥 |
| `AGENT_MAX_CONCURRENT` | `3` | 单实例并行 Agent 任务上限（1-16） |
| `AGENT_MAX_TOOL_CALLS` | `40` | 单任务工具调用总次数上限 |
| `AGENT_TASK_BUDGET_MS` | `180000` | 单任务墙钟预算（ms） |
| `AGENT_TOKEN_BUDGET_FACTOR` | `2` | token 硬顶 = 上下文窗口 × 系数 |
| `AGENT_TOKEN_BUDGET_MAX_FACTOR` | `4` | 自适应硬顶系数（上下文窗口 × N） |
| `AGENT_CONVERGENCE_ROUNDS` | `3` | 连续 N 轮无新增变化即判收敛；0 = 关闭 |
| `MCP_CONFIG_PATH` | 空 | MCP servers JSON 路径覆盖（空 = server/config/mcp-servers.json） |
| `MCP_HEARTBEAT_INTERVAL_MS` | `30000` | MCP 心跳间隔（ms），运行时夹在 5000-300000；0 = 默认 30000 |
| `API_RATE_LIMIT_PER_MIN` | `300` | /api 全局限速（每 IP 每分钟）；0 = 不限 |
| `RECOVERY_RATE_LIMIT_PER_MIN` | `10` | 恢复码端点限额（每 IP 每分钟）；0 = 不限 |
| `MODEL_SOURCE_API_KEY` | 空 | 上游模型列表拉取的 Bearer 鉴权 Key；空 = 回退 `OPENROUTER_API_KEY` |
| `MODEL_SOURCE_URL` | 空 | 上游模型列表拉取地址；空 = 禁用自动拉取 |
| `MODEL_REFRESH_INTERVAL_MS` | `3600000` | 模型列表周期刷新间隔（ms） |
| `MODEL_SYNC_RETRY_MAX_ATTEMPTS` | `3` | 模型同步重试次数上限（0-10） |
| `MODEL_SYNC_RETRY_BACKOFF_MS` | `1000` | 模型同步重试退避（ms） |
| `MODEL_SOURCE_ALLOW_INSECURE` | 空 | 允许 http（非 https）上游 URL |
| `MODEL_SOURCE_ALLOW_PRIVATE` | 空 | 允许私有/回环网段上游（仅模型同步；SSRF 仍拦截） |
| `MODEL_SOURCE_FORMAT` | `native` | 上游响应格式：native（自动探测）或 openai（显式 /v1/models） |
| `MODEL_EOL_PROBE_INTERVAL_MS` | `86400000` | EOL 自动探测间隔（ms）；0 = 禁用定时探测 |
| `OPENROUTER_API_KEY` | 空 | OpenRouter API Key（模型列表拉取 + 能力探测） |
| `HTTP_TOOL_ALLOWLIST` | 空 | HTTP 工具域名白名单（逗号分隔）；空 = 不限制 |
| `HTTP_ALLOW_INSECURE` | 空 | 允许 HTTP 工具访问 http（非 https）目标 |
| `TRIAL_MODE_ENABLED` | 空 | 试用模式开关（无 BYOK Key 可走兜底 Key，受预算闸限制） |
| `CHECKPOINT_ENABLED` | `true` | 工作区快照/回滚开关（每轮文件修改前自动捕获；v2.79.0 起默认开，空/0 = 关闭） |
| `PLAN_DAG_ENABLED` | 空 | plan 模式 DAG 执行开关（executionMode=plan 按交付物拆分执行） |
| `GOVERNANCE_GATE_ENABLED` | 空 | 治理层契约闸开关（run 装配期签发根契约 + 契约叠加校验）；空/0 = 关闭（默认） |
| `GOVERNANCE_BUDGET_ENABLED` | 空 | 治理层预算闸开关（run 装配期签发会话默认预算 + 执行后结算）；空/0 = 关闭（默认） |
| `CHECKPOINT_MAX_FILES` | `200` | 单次快照最多文件数；0 = 不限 |
| `CHECKPOINT_MAX_BYTES` | `50` | 单次快照最多总字节数（MB）；0 = 不限 |
| `CHECKPOINT_MAX_RUNS` | `20` | 证据链保留 run 数；0 = 不限 |
| `CHECKPOINT_RETENTION_MB` | `200` | 证据链保留 MB；0 = 不限（与 CHECKPOINT_MAX_RUNS 同行定义） |
| `RETENTION_DAYS` | `0` | 数据保留天数；0 = 不按时间删除（D33） |
| `DB_MAINTENANCE_INTERVAL_HOURS` | `6` | WAL checkpoint + 空间回收间隔（小时）；0 = 关闭（D33，与 RETENTION_DAYS 同行定义） |
| `RUN_REPORT_EVERY` | 空 | 汇报卡每轮必报开关（默认仅实质变化时出） |
| `RUN_REPORT_COST_THRESHOLD` | `8000` | 汇报卡成本触发阈值（prompt+completion token 用量越线即出卡）；0 = 关闭 |
| `REVIEW_ENABLED` | `1` | 独立复核开关（默认开启，设为 0 可整体关闭） |
| `OBSERVABILITY_ENABLED` | 空 | 运行轨迹埋点开关（Act/Judge/Update span 可回放） |
| `SKILL_LIBRARY_ENABLED` | `true` | 程序化技能库开关（技能列表与匹配） |
| `TRIAL_DAILY_LIMIT` | `5` | 每 IP 每日试用次数（TRIAL_MODE_ENABLED=true 时生效）；0 = 不限 |
| `TRIAL_PROVIDER` | `nvidia` | 试用锁定的上游 provider id（未自带 Key 时强制使用） |
| `TRIAL_MODEL` | `nvidia/nemotron-3-ultra-550b-a55b` | 试用锁定的模型 id（与 TRIAL_PROVIDER 配套） |
| `TRIAL_BASE_URL` | 空 | 试用锁定的上游 base URL（空 = 用 provider 注册表内置地址） |
| `UPSTREAM_TIMEOUT_MS` | `60000` | 上游首包超时（ms），运行时夹在 1000-600000 |
| `UPSTREAM_MAX_RETRIES` | `0` | 上游网络类失败重试次数（超时不重试，上限 3） |
| `FALLBACK_GLOBAL_DAILY_TOKEN_LIMIT` | `0` | 兜底 Key 全局日 token 预算（所有匿名用户合计）；0 = 不限 |
| `FALLBACK_PER_IP_DAILY_TOKEN_LIMIT` | `0` | 兜底 Key 每 IP 日 token 预算；0 = 不限 |
| `FALLBACK_PER_TASK_TOKEN_LIMIT` | `0` | 兜底 Key 单任务 token 预算（覆盖上下文×2 软闸）；0 = 不限 |
| `EXEC_TOOL_ALLOWLIST` | `git,node` | sys.exec 命令白名单（逗号分隔的逻辑命令名）；**空 = 全拒**（fail-closed） |
| `EXEC_TOOL_TIMEOUT_MS` | `60000` | sys.exec 单次调用默认超时（ms）；0 = 取默认值 |
| `EXEC_TOOL_MAX_TIMEOUT_MS` | `300000` | sys.exec 允许请求的最大超时（ms）；0 = 取默认值 |
| `POLICY_INJECT_MAX_LESSONS` | `8` | 每轮最多注入几条 π 经验；0 = 不限 |
| `POLICY_INJECT_MAX_CHARS` | `480` | 每轮注入文本字符上限（含序号前缀）；0 = 不限 |
| `THINKING_LEVEL` | `1` | 思考档位：0=直觉 / 1=推理 / 2=深度 / 3=专家 |
| `AGENT_RECALL_ENABLED` | 空 | 片4：跨会话召回注入开关；空/0 = 关闭（默认） |
| `AGENT_RECALL_MAX_HITS` | `3` | 片4：召回命中条数上限（1-10） |
| `AGENT_RECALL_MAX_CHARS` | `600` | 片4：召回注入段字符上限（0-4000；0 = 不限） |
| `AGENT_RECALL_QUERY_MODE` | `keywords` | 片4：召回查询模式（raw / keywords；非法值回落 keywords） |
| `AGENT_RECALL_MAX_KEYWORDS` | `6` | 片4：关键词模式检索词条数上限（1-10） |
| `AGENT_BUDGET_DOWNGRADE_ENABLED` | 空 | 片6：预算触顶降档开关；空/0 = 关闭（默认） |
| `AGENT_BUDGET_DOWNGRADE_RATIO` | `0.9` | 片6：触发降档的预算占用比例（0-1） |
| `AGENT_HARD_MAX_ITERATIONS` | `200` | 绝对硬闸：最大迭代数；0 = 关闭（默认 200，v2.78.1 起默认开） |
| `AGENT_HARD_WALL_CLOCK_MS` | `1800000` | 绝对硬闸：墙钟上限（ms）；0 = 关闭（默认 30 分钟，v2.78.1 起默认开） |
| `AGENT_HARD_TOKEN_BUDGET` | `0` | 绝对硬闸：token 上限；0 = 关闭（默认关，避免与成本策略耦合） |
| `AGENT_AUTO_APPROVE_EXEC` | 空 | 本机可信模式：白名单内 exec 免审批（默认关） |
| `AGENT_AUTO_APPROVE_TWO_STEP` | 空 | 更宽一档：exec 两步确认也降为免审批（仅白名单命令 + 沙箱 cwd） |
| `AGENT_PLAYBOOK_INJECT` | `summary` | R11：v4.1 演化手册运行时注入开关（`off` / `summary` / `full`；非法值回落 `summary`；test 环境默认 off） |
| `AGENT_PLAYBOOK_MAX_TOKENS` | `900` | R11：手册注入段 token 预算上限（200-4000；越界/非数字回落 900） |
| `AGENT_PLAYBOOK_PATH` | `docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md` | R11：手册文件路径（相对仓库根；绝对路径拒绝） |
| `FULLSTACK_ADAPT_DIMENSIONS` | 五维全开 JSON | fullstack-adapt：五维适配维度开关（JSON 对象，键为 目录结构/配置一致性/接口契约/依赖对齐/路由映射） |
| `FULLSTACK_ADAPT_ADVERSARY_ROUNDS` | `3` | fullstack-adapt：对抗轮数（1-10） |
| `FULLSTACK_ADAPT_ADVERSARY_DISPUTE_THRESHOLD` | `20` | fullstack-adapt：争议阈值（1-100） |
| `FULLSTACK_ADAPT_CONFIRM_TIMEOUT_MS` | `1800000` | fullstack-adapt：确认超时（ms，60000-7200000） |
| `FULLSTACK_ADAPT_DESIGN_LANGUAGE` | `zh-CN` | fullstack-adapt：设计语言（≤16 字符） |
| `FULLSTACK_ADAPT_MAX_FILE_BYTES` | `1048576` | fullstack-adapt：单文件字节上限（1-1048576） |
| `POST_SYNC_VERIFY_REPORT_PATH` | `codelens-sync-and-status-report.md` | post-sync-verify 默认报告路径 |
| `POST_SYNC_VERIFY_TIMEOUT_MS` | `60000` | post-sync-verify 超时预算（ms，1000-120000） |
| `ADMIN_TOKEN` | 空 | 管理面（MCP/插件/检查点/沙箱授权）令牌；空 = 仅本机可访问（loopback），非回环/反代部署必须设置；前端可在 设置 → 安全边界 一次性输入（仅存 sessionStorage） |

> 代码演化执行协议：`docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md`（《CodeLens 代码演化提示词 v4（Agent 执行版）》，与人格稿 `PERSONA-CODELENS-V1.md` 配套；引用可达性由 `npm run check:doc-refs` 守）。

> 口径说明：本表与 `envSchema` 的全部键由 `scripts/assert-env-docs.mjs` 做一一对应校验（91 键）：闸会递归展开 env.ts 中的 `...AGENT_SLICE_ENV_SCHEMA` / `...FULLSTACK_ADAPT_SCHEMA` / `...POST_SYNC_VERIFY_SCHEMA` 三个外部 schema，并识别同行多键（`CHECKPOINT_RETENTION_MB` / `DB_MAINTENANCE_INTERVAL_HOURS`）；独立模块（`server/src/config/admin-token.ts`）仍按 `source.ADMIN_TOKEN` 兼容读取，供中间件测试注入，语义与 envSchema 的 `ADMIN_TOKEN` 一致。

完整表见 `docs/agent/CODELENS-MANUAL.md`。

## 架构规格

| 层 | 技术栈 |
|---|---|
| 前端 | React 19.3.1 + Vite 8.3.4 + TS 5.9 + Tailwind 4.3.3 |
| 后端 | Node 22+ + Express 5.3.0 + zod 4.6.7 + node:sqlite |
| 桌面 | Electron 45 |
| 测试 | vitest + Playwright |
| 部署 | 单容器 |

版本以 `version.json` 为准（2.88.8）。**四包 `package.json` 与四份 lock 的版本字段是生成物**：升版只改 `version.json`，再跑 `npm run version:sync`（脚本从 SSOT 写入，CI 断言写入后 `git diff` 为空）；`npm run check:version-ssot` 守「手写定义点 == 1 处」。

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
- 两组数字测试集与时间点不同，不可直接比较或合并为「全量全绿」。最新版本号以 `version.json` 为准（2.88.8）。

**关键边界（未变，勿误读为能力升级）**：**CHECKPOINT_ENABLED 默认开启（v2.79.0 起；设空/0 可关闭）**、**diff 丁真实代际覆盖率增量为 0**、**sys.exec/MCP 无快照**、**diffGuard.el=1 仅必要条件**、**生产库无 rsi_generation_diff 表（只读回读返回 []/null）**、**rollback/INV-2 冻结（需真实数据+人工批准+可审计，不支持自动/多代回退）**、**一致性阴影旁路与 diff 乙不构成解封**、**账本补 3 条 verified 为事实归档非能力认定**、**产品不对外承诺"自我改进闭环"完整体**、**覆盖写有写前快照（默认开启；按 run / 文件 / 单步回滚；捕获失败进 `errors`（degraded）在界面可见，不静默失效）**。里程碑 tag：`rsi-exp166-172`（c89cc71）、`rsi-exp166-172-final`（6ff42fa），收尾报告 `docs/handoff/2026-11-20/reports/rsi_pi_final_wrapup_report.html`。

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
