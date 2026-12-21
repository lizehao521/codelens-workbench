# CodeLens 文档索引

> 344 份文档，**追加式归档**（append-only）。本页只做导航，不搬迁任何文件——搬迁会弄断历史文档里的相对链接与 CI 路径引用。
> 检索利器：`rg -n '<关键词>' docs/`；按日期命名找最新；里程碑见 `git tag`。

## 新人三分钟

1. [agent/spec.md](agent/spec.md) —— **唯一契约真相源**（v2.0），一切漂移以它为准
2. [agent/CODELENS-MANUAL.md](agent/CODELENS-MANUAL.md) —— 运行态自述：工具清单、沙箱、技能库、门禁、已知边界
3. [design/产品宪法补丁.md](design/产品宪法补丁.md) —— 对外措辞边界（§5：不承诺「自我改进闭环」完整体）与门禁读数口径（§8.4）
4. [devops/DEPLOY-RUNBOOK.md](devops/DEPLOY-RUNBOOK.md) —— 部署、蓝绿发布、回滚

## 目录地图

| 目录 | 主题 | 规模 | 关键文档 |
|------|------|------|---------|
| [agent/](agent/) | 契约与运行态 | 85 | `spec.md`、`CODELENS-MANUAL.md`、`openapi.yaml`、phase1/2 设计三件套、RSI 判决系列（RSI-REVIEW-TEST-NOTES-*）、HANDOFF 系列 |
| [audit/](audit/) | RSI 循环审计 | 65 | `PRODUCT-AUDIT-2026-10-26.md`、`codelens-rsi-loop/` 逐轮 verdict 与探针（.mts 可重跑） |
| [decisions/](decisions/) | 架构决策 | 12 | ADR-001~010、`DECISION-LOG.md`、`OPEN-DECISIONS.md`（另有根目录 `agent-decisions/` 续 ADR-011~025） |
| [design/](design/) | 设计 | 3 | 架构设计、模型能力设计、`产品宪法补丁.md` |
| [devops/](devops/) | 运维 | 6 | 自带 [README](devops/README.md)；CI/CD 流水线、部署 runbook、监控告警、代码审查引擎 |
| [governance/](governance/) | 治理 | 3 | WorkBuddy 分析、maintenance-monitor |
| [handoff/](handoff/) | 交接 | 10 | 按日期交接（2026-11-06 ~ 11-20）、CI 修复说明、RSI 看板截图 |
| [history/](history/) | 历史归档 | 124 | `root-reports/` 124 份根目录历史报告归档 |
| [plans/](plans/) | 计划 | 10 | 执行计划、上游模型同步设计、RSI-π 任务清单、缺陷修复闭环 |
| [review/](review/) + [review-20261105/](review-20261105/) | 审查 | 7 | 代码审查、性能基线、桌面端修复、2026-11-05 评审（含 `shots/` 界面截图与评估报告） |
| [prompt-book/](prompt-book/) | 提示词内容书 | 5 | 书首 + 卷一方法论 / 卷二 Agent 提示词包 / 卷三决策技能三件套 / 卷四比赛作品模板 |

## 文档纪律

- 新文档按主题入目录，文件名带日期（`YYYY-MM-DD` 或 `YYYY-MM-DD-` 前缀）以便排序
- 契约类改动先改 `agent/spec.md` §13 变更记录，再动实现
- 交接文档写「未验证 = UNEXEC」，不伪造证据
