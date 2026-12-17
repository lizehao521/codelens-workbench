# CI/CD 流水线设计说明（GitHub Actions）

> 仓库：`lizehao521/codelens-workbench`
> 工作流：`.github/workflows/ci.yml`（主门禁）、`nightly.yml`（夜间慢门）、`release.yml`（发布/回滚）、`e2e.yml`（全栈冒烟）
> 配套：`docs/devops/CODE-REVIEW-ENGINE.md`、`DEPLOY-RUNBOOK.md`、`MONITORING-ALERTING.md`

## 1. 设计目标与原则

- **fail fast**：静态门禁（typecheck + 双向审查 + 棘轮 + lint）先跑，~2 分钟内给出反馈；测试、安全、镜像层并行。
- **一切可回滚**：镜像只按 `sha-<commit>` 不可变标签晋升；发布失败/线上异常都能秒级切回上一槽。
- **一切可观测**：每个 job 独立结论；`ci-gate` 聚合为唯一 required check；审查结果落 SARIF/JSON artifact。
- **最小权限 & 供应链安全**：顶层 `permissions: contents: read`；所有第三方 action **用完整 commit SHA 锁定**；checkout `persist-credentials: false`；启用 harden-runner 记录出站流量；PR 触发 `cancel-in-progress`，main 不取消。
- **一次构建、多环境晋升**：镜像在 CI（main）构建并推送 GHCR；发布流水线只做「tag 准入 → 同提交重构建/校验 → 蓝绿部署」，不手工改生产。
- **永不手工 SSH 修生产**：所有发布/回滚都经 `release.yml → blue-green.sh`；SSH 只作为自动化通道，且严格 known_hosts 校验。

## 2. 流水线拓扑

```
PR / push main / workflow_dispatch
                │
        ┌───────▼────────┐
        │ ① static       │  typecheck(server+client) → 双向审查(PR 增量 / main 全量+棘轮)
        │  fail fast     │  → file-size 棘轮 / arch-drift / eval-config / client lint / ui-static
        └───────┬────────┘
   ┌────────────┼──────────────┬───────────────┬──────────────┐
   ▼            ▼              ▼               ▼              ▼
② server-unit ③ server-      ④ server-gates ⑤ client-test  ⑥ client-e2e
  (unit)        integration   (suite-floor/   (coverage)     (playwright +
                (self-upgrade) task-meta/...                  视觉基线)
   │            │              │               │              │
   └────────────┴──────────────┴───────┬───────┴──────────────┘
                                       ▼
             ⑦ security (gitleaks / npm audit / dependency-review)
             ⑧ codeql   (security-and-quality)
             ⑨ image    (docker build → trivy CRITICAL 门禁 → main 推送 GHCR sha-<commit>+provenance+SBOM)
                                       │
                                ┌──────▼───────┐
                                │ ⑩ ci-gate    │  if: always()，needs 全部；任一非 success/skipped → exit 1
                                └──────────────┘
```

### 2.1 ci.yml 各 job（当前实现）

| job | 触发范围 | 内容 | 超时 |
|---|---|---|---|
| `static` | 全部 | harden-runner → checkout(fetch-depth 0) → setup-node(cache 双 lock) → `typecheck` 双端 → 双向审查（PR：`--changed --base origin/${{ github.base_ref }} --gate`；其他：全量 `--gate`）→ upload-sarif → `check-file-size` / `check-arch-drift` / `check-eval-config` → `client lint` → `check:ui-static` → 上传 `review-report/` | 15 min |
| `server-unit` | 全部 | `npm run test:unit`（CI=1），排除集成类用例 | 20 min |
| `server-integration` | 全部 | `npm run test:integration`（self-upgrade / bridge-selftest / probe-selftest / sys-exec / tool-type-check / suite-env-hermetic） | 30 min |
| `server-gates` | 全部 | setup-go(1.23) → `go build -C server/krsi -o /tmp/krsi .`（`check:suite-floor` 需要 krsi 二进制，缺 Go/二进制退 2 即红）→ `check:suite-floor`、`check:task-metadata`、`check:tool-contract`、`check:runtime-view`、`check:terminal-returns` + `test:ci-guards` | 15 min |
| `client-test` | 全部 | `npm run check:coverage`（vitest + 覆盖率地板） | 15 min |
| `client-e2e` | 全部 | 构建 client → Playwright（含视觉基线，Linux 快照）→ 失败上传 `test-results` | 20 min |
| `security` | 全部 | gitleaks（密钥扫描；`.gitleaks.toml` 只对 `designTokensSha256` 哈希行做行级豁免）、`npm audit --omit=dev --audit-level=critical`（双端，artifact 留审计报告）、PR 时 dependency-review（high 阻断；仅公开仓库或已购 GHAS 的私有仓库生效，私有仓库跳过并由 npm audit 兜底） | 15 min |
| `codeql` | 全部（PR/main） | CodeQL `security-and-quality`，JavaScript/TypeScript；job 权限 `actions: read`（analyze 读取 workflow run）+ `security-events: write`；`analyze` 设 `upload: never`——私有仓库未启用 Code Scanning 时上传会报 `Code scanning is not enabled for this repository`，SARIF 落 `results/` 由 `codeql-sarif` artifact 留档（启用 Code Scanning 后去掉该参数即恢复上传） | 30 min |
| `image` | needs 测试+安全全部 | buildx 构建（`GIT_COMMIT=${{ github.sha }}`）→ Trivy 扫描（SARIF，HIGH/CRITICAL 仅报告）→ **Trivy 门禁（可修复 CRITICAL 即失败）** → 仅 `push main` 登录 GHCR 推送 `ghcr.io/<owner>/<repo>:sha-<full-sha>`（禁止 `latest`）+ provenance + SBOM | 30 min |
| `ci-gate` | `if: always()` | 解析 `toJSON(needs)`，任一 job 结果不在 `success/skipped` → 列名并 exit 1 | 5 min |

> 镜像标签：`sha-${GITHUB_SHA}` 为不可变标签；不发 `latest`。发布流水线在 tag 上额外打 `vX.Y.Z`，而**部署只引用 `sha-<commit>`**（`release.yml` 的 deploy 步骤），保证溯源到具体提交。
> Docker 构建传入 `--build-arg GIT_COMMIT=<full sha>`，`scripts/build-hash.mjs` 写入 `server/dist/build-info.json`；镜像内 `/api/health` 的 `gitCommit` 即该 SHA 前 7 位（蓝绿脚本 `verify_public` 用它做版本防呆）。

### 2.2 nightly.yml（慢门，02:00 Asia/Shanghai）

| job | 内容 |
|---|---|
| `deep-review` | 全量双向审查 `--gate`（不带 `--changed`），报告/SARIF 上传（保留 30 天） |
| `server-deep` | `npm run test:coverage && npm run check:coverage-floor`；`npm run check:mutation`（变异探针 92 个变异体） |
| `nightly-gate` | 汇总，任一失败即红 |

### 2.3 release.yml（tag / 手动）

| job | 内容 |
|---|---|
| `preflight` | tag 必须 `vX.Y.Z`；checkout 的提交必须是该 tag 指向；`server/client package.json` 版本与 tag 一致；提交必须是 `origin/main` 祖先；该提交必须已有成功的 `ci-gate` check-run（`checks: read`） |
| `build-push` | 构建（`GIT_COMMIT=$SHA`）→ Trivy CRITICAL 门禁 → 推送 `sha-<commit>` + `vX.Y.Z`（provenance + SBOM） |
| `deploy` | `environment: production`（建议开启 Required reviewers）→ 配置 SSH（严格 known_hosts / IdentitiesOnly / BatchMode）→ 远端 `docker login ghcr.io`（token 走 stdin）→ `sudo -n blue-green.sh deploy --image <sha-ref> --expect-commit <sha>` |
| `rollback` | `workflow_dispatch mode=rollback` → `blue-green.sh rollback`（切回 `previous` 槽） |
| `status` | `workflow_dispatch mode=status` → `blue-green.sh status`（只读，不进生产环境审批） |

`release` 并发组固定为 `release-deploy` 且不取消：同一时间只允许一个发布/回滚，避免双流程写同一份 `.deploy/` 状态。

### 2.4 e2e.yml（每日 11:00 Asia/Shanghai + 手动）

`bash scripts/e2e.sh`：server 构建 + client 构建 + v2 Agent 端点 + Playwright 全栈冒烟；action 已全部 SHA 锁定、`permissions: contents: read`、checkout `persist-credentials: false`。

## 3. 双向审查门禁（核心门禁）

- 规则与算法：见 [`CODE-REVIEW-ENGINE.md`](./CODE-REVIEW-ENGINE.md)。
- 当前基线（首次全量）：**595 文件 / 1414 条**（P0=0、P1=186、P2=269、P3=959；逻辑→质量 318、质量→逻辑 1017、交叉热点 79）。
- 门禁语义：
  - **PR**：只报变更行上的发现，命中 ≥ P1 即阻断（不会因为存量问题卡住无关 PR）；
  - **main / nightly**：全量扫描 + `rule × file` 计数棘轮（只许降不许涨）；新增回归 exit 1。
- SARIF 上传在私有仓库当前套餐下若不可用，`continue-on-error` 不影响门禁；报告仍以 artifact 形式留档。
- 人工刷新基线：`node scripts/review/cross-review.mjs --update-baseline`，基线 diff 必须在 PR 里单独 review。

## 4. 供应链与安全基线

### 4.1 Action 锁定清单（完整 commit SHA）

| Action | 版本 | Commit SHA |
|---|---|---|
| `actions/checkout` | v4 | `11d5960a326750d5838078e36cf38b85af677262` |
| `actions/setup-node` | v4 | `49933ea5288caeca8642d1e84afbd3f7d6820020` |
| `actions/setup-go` | v5.6.0 | `40f1582b2485089dde7abd97c1529aa768e1baff` |
| `actions/upload-artifact` | v4 | `ea165f8d65b6e75b540449e92b4886f43607fa02` |
| `actions/dependency-review-action` | v3 | `cc4f6536e38d1126c5e3b0683d469a14f23bfea4` |
| `github/codeql-action/upload-sarif`（及 init/analyze） | v3 | `107d1bed955603d0450c957e04541fd3660ec063` |
| `step-security/harden-runner` | v2 | `a0aec960f8e7f7f2a0335a089fb53d28a4bedeab` |
| `gitleaks/gitleaks-action` | v2 | `ff98106e4c7b2bc287b24eaf42907196329070c7` |
| `aquasecurity/trivy-action` | 0.35.0 | `57a97c7e7821a5776cebc9bb87c984fa69cba8f1` |
| `docker/setup-buildx-action` | v4 | `f87e5991a6d7451dcb8d9637bfbc97413f497069` |
| `docker/login-action` | v4 | `8aa5831fb8d48d8f76594c7ddde61ae58019f550` |
| `docker/build-push-action` | v7 | `c3c9e263c25d99ce0380d002d59b67737d91b0dc` |

升级 action 时的流程：`git ls-remote --tags https://github.com/<owner>/<repo>` 取目标版本 commit SHA →
改 workflow 并保留 `# vX` 行尾注释 → PR 跑通后合并。**禁止**用 `@v4`/`@main` 这类可移动引用。

### 4.2 权限与凭据

- 顶层 `permissions: contents: read`；仅 `static`/`nightly.deep-review`/`image`/`release.build-push` 需要 `security-events: write`（上传 SARIF），`image`/`build-push` 需要 `packages: write`，`preflight` 需要 `checks: read`。
- 不使用 `pull_request_target`；checkout 一律 `persist-credentials: false`，防止后续步骤用 `GITHUB_TOKEN` 反写仓库。
- 不把任何密钥写进 workflow / 仓库 / 镜像：生产 `.env` 只在部署机 `deploy/codelens.env`（`chmod 600`，`.gitignore` 已忽略）；镜像构建上下文由 `.dockerignore` 排除 `.env*`（仅保留 `.env.example`），Dockerfile 不 `COPY .env`。
- Gitleaks 门禁拦截误提交；`npm audit` 只看生产依赖 critical；Trivy 镜像门禁阻断「可修复的 CRITICAL」。

## 5. 分支保护 / 合并门禁配置

> **现状说明**：本仓库是私有仓库 + GitHub Free 账号，GitHub API 设置分支保护返回 `403 Upgrade to GitHub Pro`，**无法用 API 自动开启 Required status checks**。已在流水线侧做补偿控制：

1. **发布入口强制校验**：`release.yml` 的 `preflight` 通过 Check Runs API 检查提交必须存在 `conclusion=success` 的 `ci-gate`；即使有人绕过 PR 直推/打 tag，也无法发布未过 CI 的提交。
2. **约定 required check**：PR 合并前人工确认 `ci-gate` 为绿（它已聚合全部 9 个 job）。

若账号升级到 Pro/Team 或改用 GitHub Rulesets 可用，在仓库 Settings → Branches（或 Rulesets）配置：

- Branch name pattern：`main`
- ✅ Require a pull request before merging（至少 1 个 approving review；Dismiss stale approvals）
- ✅ Require status checks to pass before merging → 搜索并勾选 **`ci-gate`**（显示名 `⑤ ci-gate（聚合）`）；✅ Require branches to be up to date
- ✅ Require conversation resolution
- ✅ Require linear history（可选）
- ✅ Do not allow bypassing the above settings（含管理员）
- ❌ 不允许 force push / 删除 main
- 不要勾选 `ci-gate` 之外的单个 job 作为 required（job 名易变；聚合 gate 才是唯一契约）

本地可选的 pre-push 防呆（没有服务端保护时的兜底）：

```bash
# .git/hooks/pre-push（chmod +x）
#!/usr/bin/env bash
set -euo pipefail
node scripts/review/cross-review.mjs --changed --base origin/main --gate --quiet || {
  echo "双向审查未通过：先修复 P0/P1 再 push"; exit 1;
}
```

## 6. 本地复现 CI

```bash
# 依赖（注意：npm ≥12 对 lock 中指向 npmmirror 的 remote 包会报 EALLOWREMOTE，
# 本地可用 `npm ci --allow-remote=all`；CI 的 Node 22.22.3 自带 npm 10 不受影响）
npm ci --prefix server --allow-remote=all --no-audit --no-fund
npm ci --prefix client --allow-remote=all --no-audit --no-fund

# ① 静态门禁
npm run typecheck --prefix server && npm run typecheck --prefix client
node scripts/review/cross-review.mjs --md review-report/cross-review.md --json review-report/cross-review.json --sarif review-report/cross-review.sarif --gate
node scripts/check-file-size.mjs
node scripts/check-arch-drift.mjs
node scripts/check-eval-config.mjs
npm run lint --prefix client
npm run check:ui-static --prefix client

# ② server 测试（与 ci.yml 一致）
cd server
npm run test:unit
npm run test:integration
npm run check:suite-floor && npm run check:task-metadata && npm run check:tool-contract && npm run check:runtime-view && npm run check:terminal-returns
npm run test:ci-guards
cd ..

# ③ client 测试 / e2e
npm run check:coverage --prefix client
cd client && npm run build && npx playwright test && cd ..

# ④ 镜像
docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t codelens:local .
```

> 实测记录（2026-12-17，本机 Linux）：server unit 281 文件 / 2279 passed；client vitest 325 passed；
> client e2e 5 passed / 1 skipped；`cross-review --gate` exit 0；file-size 1049 文件 0 越线；
> docker build 成功，容器 `/api/health` 返回 `status=ok`（uid=1000，`gitCommit` 由 build-arg 注入）。

## 7. 失败排查速查

| 症状 | 首查 |
|---|---|
| `static` 的 review 步骤红 | 看 artifact `review-report/cross-review.md` 的「变更行」明细；P1 多为 `L2Q-empty-catch`（若无注释）或 `X2L-cross-hotspot` |
| `check-file-size` 红 | 看输出里越线的文件与 ceiling；按仓库约定**抽模块**压行数，不要抬 `file-size-baseline.json`；`tests/self-upgrade/project-instructions.test.ts` 对 `agent-loop.service.ts` 的 `withWorkspace` 有机械断言，别动它 |
| `ui-static` 红（token hash / 硬编码色） | 若设计令牌是有意修改，运行 `cd client && node scripts/check-ui-static.mjs --update-baseline` 并提交基线；硬编码色改 `var(--c-*)` 令牌 |
| `client-e2e` 视觉基线 4px 级差异 | 先查布局改版是否漏更新快照；确认无误后本地 `npx playwright test --update-snapshots`，提交 `client/e2e/__screenshots__/linux/...` |
| 双向审查报 `Q2L-import-cycle` 假阳性 | 确认是否为 `import type` / `isTypeOnly` 导入；引擎应跳过类型导入，未跳过则是 bug |
| `npm ci` 报 `EALLOWREMOTE` | 本地 npm ≥12 策略：`--allow-remote=all`；不要改 lock 的 registry 指向 |
| gitleaks 报 `generic-api-key`（`ui-static-baseline.json`） | 该值是 `designTokensSha256`（64 位十六进制样式令牌摘要）非密钥；`.gitleaks.toml` 用 `regexTarget = "line"` 只豁免这一行，禁止放宽到整文件/整仓 |
| `check:suite-floor` 报 `[P2] 前置不可得：krsi 无法启动` | 本地：装 Go ≥1.23 后 `go build -C server/krsi -o /tmp/krsi .`（或 `npm run test:krsi`，产物写系统临时目录）；CI 已由 setup-go + build 步骤保证 |
| `image` 的 Trivy 门禁红 | 看 `trivy-results.sarif` / 日志里的 CVE；升级基础镜像或依赖，禁止用 `--ignore-unfixed=false` 绕过 |

## 8. 残余风险与后续建议

- **分支保护缺失**（Free 私有仓库限制）：目前依赖 `ci-gate` 约定 + 发布入口校验；建议升级套餐开启 Required checks + Rulesets，或切换自托管 Git 服务后配置等价门禁。
- **CodeQL 与 dependency-review 在私有仓库（2026-12-17 实跑结论）**：CodeQL 分析本身可在 Free 私有仓库运行（job 需 `actions: read` 读取 workflow run）；但上传 SARIF 依赖 Code Scanning（私有仓库属 GHAS 能力），故 `analyze` 用 `upload: never` 保留扫描并以 `codeql-sarif` artifact 留档，待公开仓库/升级 GHAS 后移除该参数即恢复上传。`actions/dependency-review-action` 在未购 GHAS 的私有仓库报 `Dependency review is not supported on this repository`，已按 `github.event.repository.private == false` 条件跳过（升级 GHAS 后自动生效），生产依赖 critical 仍由 `npm audit` 阻断。
- **门禁脚本的依赖可解析性**：`check:tool-contract` 所用根目录脚本 `scripts/assert-tool-registry-contract.mjs` 原先直接 `import 'p-limit'`，而该包只装在 `server/node_modules`，根目录没有 `node_modules` → 任何干净 checkout（CI / 新机器）都 `ERR_MODULE_NOT_FOUND`（本地此前同样红，只是被更早的 suite-floor 挡住未暴露）。已改为用 `createRequire(server/package.json)` 从 server 依赖树加载，无需在仓库根新增包管理文件。
- **server-gates 依赖 Go 工具链**：`check:suite-floor` 需要可执行的 `krsi`（默认 `/tmp/krsi`，可用 `KRSI_BIN_PATH` 覆盖）；CI 用 `actions/setup-go`(1.23.x) + `go build -C server/krsi -o /tmp/krsi .` 构建，缺失时脚本按契约退 2（CI 视为失败，不伪装通过）。
- **npm 审计噪声**：`audit-report` 为 `continue-on-error` 留档，真正阻断的是 `critical` 级别；按季度清理 high 依赖。
- **e2e 双份**：`ci.yml` 的 `client-e2e` 与 `e2e.yml` 的全栈脚本覆盖不同层次，保留；若耗时成为瓶颈可把全栈 e2e 降为每日一次（已是）。
