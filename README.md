# CodeLens — 看得见的本地 Agent 工作台

![CodeLens](docs/assets/banner.svg)

[![CI](https://github.com/lizehao521/codelens-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/lizehao521/codelens-workbench/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A5%2022.5-green)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org)

> 用自然语言提需求，Agent 自主调用工具（文件 / 代码 / 系统 / HTTP / MCP），**每一步调用看得见、碰高危问过你、事后查得到**。BYOK（自己的 API Key），单用户、可自托管。

## 它是什么

- 一个**本地优先**的 Agent 工作台：网页端（Express）+ 桌面端（Electron）+ 终端 CLI，三端同一入口
- 不是又一个聊天框：工具调用全流程可视化（名称 / 参数 / 状态 / 耗时 / 结果），会话与调用记录服务端持久化
- 不是多租户 SaaS：单用户自托管，推理成本由你自己的 Key 承担

## 特性

- **统一入口**：一个端口三个前端 —— `/` 主工作台、`/evo/` 推演工作台、`/rsi` RSI 自回归看板；`codelens` CLI 全量能力
- **工具调用透明可控**：原生 function calling / ReAct 双通道，工具可见，时间线十字段 + 7 态渲染
- **三档审批**：soft / hard / two_step，签名审批通道；高危工具（sys.exec 等）默认人审
- **BYOK 安全边界**：Key 仅存浏览器 localStorage，服务端不落库、不记日志、请求时前端透传
- **MCP 连接器**：stdio Server 生命周期管理（心跳 / 重连 / 能力探测 / 冲突检测），未连接时对模型完全不可见（AC-12）
- **沙箱执行**：文件工具限定沙箱根，符链拦截
- **RSI 自我演进（内部研发旁路）**：跨代判决、证据落表、计划准入闭环 —— 见下方边界声明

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
cd server && npm test        # typecheck + vitest + 验收套件 + krsi
cd client && npm test
cd client && npm run test:e2e
```

CI（GitHub Actions）双 job：`server`（typecheck + 验收套件 + krsi）、`client`（tsc + vitest + ui-static + 浏览器 e2e）。

## 统一入口与 CLI

```bash
sh run.sh start|stop|status|restart   # 主服务 8789 + 推演后端 5174 一并拉起
```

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
- **Windows（计划任务）**：管理员 PowerShell 执行 `deploy\windows\install-autostart.ps1 -Build`

两者都会完成依赖安装/构建、生成 `server/.env`、注册自启（主服务 + 推演后端 + 每 2 分钟探活自愈）。配置清单见 [deploy/systemd/README.md](deploy/systemd/README.md) / [deploy/windows/README.md](deploy/windows/README.md)。

## 架构规格

| 层 | 技术栈 |
|---|---|
| 前端 | React 19.3.1 + Vite 8.3.4 + TS 5.9 + Tailwind 4.3.3 |
| 后端 | Node 22+ + Express 5.3.0 + zod 4.6.7 + node:sqlite |
| 桌面 | Electron 45 |
| 测试 | vitest + Playwright |
| 部署 | 单容器（CI → GHCR → 蓝绿发布，见 [发布流水线](.github/workflows/release.yml)） |

版本以 `package.json` 为准（当前 2.78.0），四包版本由 `version-consistency` 用例守一致。

## 安全与隐私

- **BYOK 四条边界**：Key 仅存浏览器 localStorage；服务端不落库；服务端不记日志；仅在请求时由前端透传
- **默认仅本机**：`HOST=127.0.0.1`；服务带高危工具与恢复码端点，容器/局域网暴露需显式设 `0.0.0.0` 并自知风险
- **写操作边界**：覆盖写前弹确认（AC-04）；连接器 token 只读；仓库写操作需用户 PAT
- 环境变量完整表见 `docs/agent/CODELENS-MANUAL.md`

## RSI 自我演进（内部研发旁路 · 措辞边界）

> 遵 `docs/design/产品宪法补丁.md` §5：本节所述「自我演进 / 闭环 / 已落地」均为**内部研发旁路**的判据工程进展描述，**不构成对用户对外承诺产品具备"自我改进闭环"完整体**。

- 已落地：跨代判决、一致性阴影旁路（仅审计）、failure 证据落表、diff 乙/丁、长任务分解内核、计划准入闭环（`fs.write` 携带 `planItemId` 经写闸逐条准入）、进化策略技能库（开关 `SKILL_LIBRARY_ENABLED`）
- 诚实边界：**RSI 定时调度已装配但真实成功率低**（36 条历史重判 infra 34 / failed 2 / ok 0，非「全自动自愈」）；**CHECKPOINT_ENABLED 默认关闭**；**MCP 仅 stdio**；覆盖写无写前备份
- 细节与门禁读数：`docs/agent/spec.md`、`docs/agent/CODELENS-MANUAL.md`

## 文档导航

| 文档 | 说明 |
|------|------|
| [docs/agent/spec.md](docs/agent/spec.md) | **唯一契约真相源**（v2.0） |
| [docs/agent/CODELENS-MANUAL.md](docs/agent/CODELENS-MANUAL.md) | 运行态自述：工具清单、沙箱、技能库、门禁、已知边界 |
| [docs/agent/openapi.yaml](docs/agent/openapi.yaml) | OpenAPI v2.0 契约 |
| [docs/decisions/](docs/decisions/) + [agent-decisions/](agent-decisions/) | ADR-001~025 决策记录 |
| [docs/devops/DEPLOY-RUNBOOK.md](docs/devops/DEPLOY-RUNBOOK.md) | 部署与蓝绿发布手册 |
| [AGENTS.md](AGENTS.md) | 仓库级操作规则（Agent 先读） |
| [docs/README.md](docs/README.md) | **文档索引**（344 份按目录导航，追加式归档不搬迁） |
| [docs/prompt-book/](docs/prompt-book/) | **提示词内容书**（方法论 / Agent 提示词包 / 决策技能 / 比赛模板四卷） |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 贡献指南（门禁 / 提交规范 / 诚实纪律） |
| [SECURITY.md](SECURITY.md) | 安全边界与漏洞报告 |
| [CHANGELOG.md](CHANGELOG.md) | 变更日志 |

## 许可

[MIT](LICENSE)。变更历史见 [CHANGELOG.md](CHANGELOG.md)。

---

[English version](./README.en.md) · 文档总索引 [docs/README.md](docs/README.md) · 发布流程 [docs/devops/RELEASE.md](docs/devops/RELEASE.md)
