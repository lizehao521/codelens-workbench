# DevOps / CI-CD 交付索引

本目录是「可靠 CI/CD 流水线 + 双向代码审查 + 容器化蓝绿部署 + 监控告警」的全套交付文档。
所有配置都在仓库内版本化，可直接在 GitHub Actions 与部署机落地。

## 文档地图

| 文档 | 内容 | 什么时候看 |
|---|---|---|
| [`CI-CD-PIPELINE.md`](./CI-CD-PIPELINE.md) | `ci.yml` / `nightly.yml` / `release.yml` / `e2e.yml` 的 job 拓扑、门禁阈值、SHA 锁定清单、权限模型、分支保护配置、本地复现命令、失败排查 | 改流水线 / CI 红了 / 配仓库设置 |
| [`CODE-REVIEW-ENGINE.md`](./CODE-REVIEW-ENGINE.md) | 双向审查引擎（逻辑→质量 18 条 + 质量→逻辑 11 条 + 交叉热点 + 循环依赖）的规则表、严重级、PR 增量与基线棘轮语义、SARIF、扩展规则方法 | 看审查报告 / 加规则 / 调阈值 |
| [`DEPLOY-RUNBOOK.md`](./DEPLOY-RUNBOOK.md) | 蓝绿/灰度/回滚、首次部署（主机/nginx/sudoers/GitHub secrets）、发布后验证清单、密钥轮换、备份恢复、故障排查、状态机速查 | 发布 / 回滚 / 部署机排障 |
| [`MONITORING-ALERTING.md`](./MONITORING-ALERTING.md) | SLO 与错误预算、监控架构（探针 textfile + blackbox + node_exporter）、指标字典、14 条告警规则、R1–R8 runbook、看板查询、演练 | 配监控 / 告警响了 / 写复盘 |
| [`FULL-CODE-REVIEW-REPORT-2026-12-17.md`](./FULL-CODE-REVIEW-REPORT-2026-12-17.md) | 全量 595 文件扫描结果、确认并修复的真实缺陷（D-01~D-06）、交叉热点 Top 20 分诊、高命中规则抽检、测试与门禁实跑记录、后续排期 | 了解这次查出了什么、还剩什么 |

## 交付物清单

**流水线**

- `.github/workflows/ci.yml`：PR / main 主门禁（静态 fail-fast → 并行测试 → 安全 → 镜像 → `ci-gate` 聚合）
- `.github/workflows/nightly.yml`：夜间慢门（全量双向审查 + 覆盖率地板 + 变异探针）
- `.github/workflows/release.yml`：tag 准入 → 构建推送 GHCR（`sha-<commit>`）→ `production` 审批 → SSH 蓝绿部署；含 `rollback` / `status`
- `.github/workflows/e2e.yml`：全栈 e2e（已补 SHA 锁定与最小权限）

**双向审查引擎**（零新增依赖，复用 `server` 的 typescript）

- `scripts/review/cross-review.mjs`：CLI（`--changed/--base/--gate/--update-baseline/--md/--json/--sarif/--fail-on`）
- `scripts/review/lib/ast.mjs`：TypeScript AST 上下文、函数度量（圈复杂度/嵌套/行数/await 位置）
- `scripts/review/rules/logic-to-quality.mjs`：逻辑→质量 18 条规则
- `scripts/review/rules/quality-to-logic.mjs`：质量→逻辑 11 条规则 + 循环依赖分析（跳过 `import type`）
- `scripts/review/review-baseline.json`：全量基线棘轮（当前 1414 条，按 `规则×文件` 计数）

**容器与部署**

- `Dockerfile`：多阶段构建修复（`scripts/build-hash.mjs` 拷入、`GIT_COMMIT` build-arg、`USER node` uid 1000）；`server/package.json` 将 `typescript` 移入 `dependencies`
- `deploy/blue-green.sh`：`deploy | canary | switch | rollback | status`，fail-closed，首次部署/切换状态修复
- `deploy/docker-compose.bluegreen.yml`：双槽（127.0.0.1:8789/8790）+ 共享命名卷 + healthcheck + `mem_limit` + `no-new-privileges` + `host-gateway`
- `deploy/nginx/codelens.conf`、`deploy/nginx/codelens-upstream.conf`：8788 反代 + `/api/health` 无认证探针
- `deploy/codelens.env.bluegreen.example`：容器内路径版生产 env 示例（不含机密）

**监控告警**

- `deploy/monitoring/health-probe.sh` + `codelens-health-probe.{service,timer}`：30s 探针 → node_exporter textfile 指标（含 `commit_mismatch` 版本防呆）
- `deploy/monitoring/prometheus-rules.yml`：14 条告警 + 2 条 recording（SLO 可用率）
- `deploy/monitoring/blackbox.yml`、`prometheus-scrape.example.yml`：外网主动探测与抓取配置示例

## 30 秒上手

```bash
# 1) 本地全量审查（先装 server 依赖；引擎复用其中的 typescript）
npm ci --prefix server --allow-remote=all --no-audit --no-fund
node scripts/review/cross-review.mjs --md review-report/cross-review.md --json review-report/cross-review.json --gate

# 2) 本地构建镜像并验健康（注入 commit 以便 /api/health 可溯源）
docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t codelens:local .
docker run -d --name codelens-local -p 127.0.0.1:18080:8080 codelens:local
curl -s http://127.0.0.1:18080/api/health

# 3) 上线前必读：先在仓库配好 Secrets/Variables/Production 审批，再按 DEPLOY-RUNBOOK §2 首次部署
```

## 本次改动一览（`git status` 亦可见）

- 修改：`Dockerfile`、`server/package.json`、`server/package-lock.json`、`scripts/build-hash.mjs`、
  `.github/workflows/{ci,e2e}.yml`、`.gitignore`、
  `server/src/tools/builtin/path-jail.ts`、`server/src/services/agent/agent-loop.service.ts`、
  `server/tests/slot-reasoner.test.ts`（新增 `server/tests/fixtures/slot-reasoner.harness.ts`）、
  `client/src/styles/app.css`、`client/eslint.config.js`、`client/package.json`、`client/package-lock.json`、
  `client/scripts/ui-static-baseline.json`、`client/e2e/__screenshots__/linux/visual-baseline.spec.ts/task-input-empty.png`
- 新增：`scripts/review/**`、`deploy/{blue-green.sh,docker-compose.bluegreen.yml,codelens.env.bluegreen.example}`、
  `deploy/nginx/{codelens.conf,codelens-upstream.conf}`、`deploy/monitoring/**`、`docs/devops/**`、
  `.github/workflows/{nightly,release}.yml`
- 未提交：改动保留在工作树（基于 `c0e964c`），请 review 后按团队流程提交/开 PR；生产环境变量、GitHub Secrets 不在仓库内。
