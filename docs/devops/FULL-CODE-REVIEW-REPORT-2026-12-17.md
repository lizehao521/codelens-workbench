# 全量代码审查与缺陷报告（2026-12-17）

- 仓库：`lizehao521/codelens-workbench`（基线提交 `c0e964c`，版本 2.75.0，工作树含本次修复）
- 范围：`server/src`、`client/src`、`desktop/main.cjs`、`desktop/lib`，共 **595** 个源码文件（1074 个含测试的 TS/TSX 文件中的生产源码部分）
- 方法：**双向审查引擎**（`scripts/review/cross-review.mjs`，见 [`CODE-REVIEW-ENGINE.md`](./CODE-REVIEW-ENGINE.md)）+ 全量测试实跑 + 容器/部署链路实测
- 结论摘要：**0 个 P0 逻辑错误**；规则命中 1414 条（P1=186 / P2=269 / P3=959），其中 **107 条 P1 空 catch 经抽检绝大多数为已注释的 best-effort 清理**（见 §4），**真正阻断发布的 2 个 P0 级缺陷出现在 Docker 构建/运行链路，已修复并实测通过**（见 §2）。

## 1. 全量扫描统计

| 严重级 | 数量 | 说明 |
|---|---|---|
| P0（确定逻辑错误，阻断） | **0** | `L2Q-nan-compare` / `L2Q-bad-typeof` / `L2Q-assign-in-condition` 全为 0 |
| P1（高置信缺陷 / 交叉热点） | 186 | 其中 107 条 `L2Q-empty-catch`、79 条 `X2L-cross-hotspot` |
| P2（需人工确认） | 269 | 圈复杂度、循环 await、any 逃逸、吞 Promise、sort 无比较器等 |
| P3（提示 / 质量债） | 959 | 非空断言 368、长函数 126、布尔链 116 等 |

方向分布：逻辑→质量 **318** 条；质量→逻辑 **1017** 条；交叉热点 **79** 条（同一函数两侧同时命中）。

### 规则命中排行（全量 Top）

| 级别 | 规则 | 方向 | 命中 | 说明 |
|---|---|---|---|---|
| P3 | `Q2L-non-null-assertion` | 质量→逻辑 | 368 | `x!` 隐藏 null/undefined 分支 |
| P2 | `Q2L-high-cyclomatic` | 质量→逻辑 | 129 | 圈复杂度 ≥16 |
| P3 | `Q2L-long-function` | 质量→逻辑 | 126 | 函数 >90 行 |
| P3 | `Q2L-boolean-chain` | 质量→逻辑 | 116 | 布尔链 ≥6 项 |
| P1 | `L2Q-empty-catch` | 逻辑→质量 | 107 | 空 catch 吞异常（抽检见 §4） |
| P3 | `L2Q-async-without-await` | 逻辑→质量 | 100 | async 函数无 await |
| P3 | `Q2L-duplicate-block` | 质量→逻辑 | 84 | 文件内重复语句块 |
| P1 | `X2L-cross-hotspot` | 交叉 | 79 | 逻辑缺陷 × 质量风险同一函数 |
| P3 | `Q2L-deep-nesting` | 质量→逻辑 | 74 | 嵌套 >4 层 |
| P2 | `L2Q-await-in-loop` | 逻辑→质量 | 57 | 循环内 await（串行/并发语义） |
| P3 | `Q2L-long-line` | 质量→逻辑 | 54 | 单行 >220 字符 |
| P2 | `Q2L-any-escape` | 质量→逻辑 | 32 | `any` 逃逸 |
| P2 | `L2Q-promise-catch-swallow` | 逻辑→质量 | 30 | `.catch(() => {})` 吞错 |
| P3 | `Q2L-many-params` | 质量→逻辑 | 22 | 参数 ≥6 |
| P2 | `L2Q-sort-no-comparator` | 逻辑→质量 | 20 | `.sort()` 无比较器 |
| P3 | `Q2L-dead-top-level` | 质量→逻辑 | 12 | 顶层死代码 |
| P3 | `L2Q-parseint-no-radix` | 逻辑→质量 | 2 | `parseInt` 未指定进制 |
| P2 | `L2Q-reduce-no-initial` | 逻辑→质量 | 1 | `reduce` 无初始值 |
| P3 | `L2Q-todo-debt` | 逻辑→质量 | 1 | TODO/FIXME |

> 其余规则（`L2Q-eqeqeq`、`Q2L-ts-directive`、`Q2L-import-cycle` 等）命中 0；`import-cycle` 分析已排除
> `import type`/`isTypeOnly` 类型导入（修复了一次 `api-rsi.ts ↔ rsi-iteration-normalize.ts` 的误报）。

## 2. 确认并修复的真实缺陷（阻断级）

### D-01（P0）生产镜像缺少运行时依赖 `typescript` → 容器启动即崩溃

- **发现方式**：`docker build` 通过后实际启动镜像，`/api/health` 未起来；`docker logs` 报
  `ERR_MODULE_NOT_FOUND: Cannot find package 'typescript' imported from /app/server/dist/tools/builtin/code-check.tool.js`。
- **根因**：`server/src/services/agent/write-guard.ts`、`src/tools/builtin/code-check.tool.ts`、
  `src/services/code-review/dimension-checkers/*.checker.ts` 在**运行时** `import ts from 'typescript'`，
  但 `server/package.json` 把 `typescript` 放在 `devDependencies`；Dockerfile runtime 阶段执行
  `npm ci --omit=dev` → 镜像里没有 typescript，进程启动即失败。CI 的 `npm ci`（含 dev）与单测全绿，
  因此这个问题**只在生产镜像暴露**。
- **修复**：把 `typescript: ~5.9` 从 `devDependencies` 移到 `dependencies`（`server/package.json` +
  `server/package-lock.json` 顶部依赖清单与 `dev` 标记同步更新；不改版本号）。
- **验证**：重建镜像（`docker build --build-arg GIT_COMMIT=localdevtest -t codelens:ci-test .`）→
  `docker run` → `curl /api/health` 返回 `{"status":"ok",...,"db":{"ok":true,...},"sandbox":{"writable":true}}`。

### D-02（P0）Dockerfile `server-build` 缺 `scripts/build-hash.mjs` → 镜像构建必失败

- **发现方式**：首次 `docker build` 在 `RUN npm run build` 报
  `Cannot find module '/app/scripts/build-hash.mjs'`（exit 1）。
- **根因**：`server` 的 `build` 脚本 = `tsc && node ../scripts/build-hash.mjs`，而 `server-build` 阶段位于
  `/app/server`、只 `COPY server/ ./`，仓库根 `scripts/` 不在上下文内。
- **修复**：
  1. `Dockerfile` server-build 阶段显式 `COPY scripts/build-hash.mjs /app/scripts/build-hash.mjs`；
  2. `scripts/build-hash.mjs` 支持 `GIT_COMMIT` 环境变量（容器无 `.git`），并截取前 7 位与 `/api/health`
     既有语义一致；本地无该变量时仍回退 `git rev-parse --short HEAD`；
  3. `ci.yml` / `release.yml` 的 docker build 步骤注入 `build-args: GIT_COMMIT=${{ github.sha }}`，
     保证镜像内 `gitCommit` 可溯源，蓝绿脚本 `--expect-commit` 的对外复验才能生效。
- **验证**：镜像重建成功；容器内 `/api/health` 的 `gitCommit` 为注入值前 7 位（测试注入 `localdevtest` → `localde`）；
  `server npm run build` 本地输出 `gitCommit: c0e964c` 正常。

### D-03（P1，安全加固）运行镜像以 root 运行

- **根因**：runtime 阶段未设 `USER`，容器内进程 uid=0；配合 `no-new-privileges` 仍不符合最小权限。
- **修复**：`Dockerfile` 末尾 `mkdir -p /app/server/data /app/server/workspace && chown -R node:node /app/server` +
  `USER node`（node:alpine 内置 uid=1000）；命名卷首次挂载继承镜像内目录属主，数据/工作区可写。
- **验证**：`docker exec <container> id -u` → `1000`，`/api/health` 的 `db.ok=true`、`sandbox.writable=true`。
- **注意**：如果宿主机上已有旧卷（曾由 root 创建），需一次性 `chown -R 1000:1000`（见 `DEPLOY-RUNBOOK.md` §9）。

### D-04（P2）蓝绿脚本首次部署把空槽写成 `previous` + `switch` 后未停旧槽

- **根因 A**：首次部署 `active` 为空 → 脚本把 `green` 视作当前活跃；成功后无条件 `previous=green`，
  但 `green` 从未记录过镜像，`rollback` 会 `die: 槽位 green 没有镜像记录`。**修复**：仅当旧 `active` 有镜像记录时才写
  `previous`，否则删除 `previous`（语义：无可回滚版本）。
- **根因 B**：`switch`（灰度后全量）只改 upstream 与状态，不停止旧槽容器；1C2G 上两个 Node 进程同时驻留会挤爆内存。
  **修复**：切换并复验成功后用旧槽记录的镜像 `compose stop` 旧槽（`rollback` 会重新 `up -d` 旧槽，不影响秒级回滚）。
- **验证**：`bash -n deploy/blue-green.sh` 通过；逻辑与 `deploy`/`rollback` 状态机推演一致（见运行手册 §10）。

### D-05（P1，CI 红灯）三类既有 CI 失败修复

| 失败 job | 根因 | 修复 |
|---|---|---|
| `static` / `server-gates`：`check-file-size` 越线 | `agent-loop.service.ts` 1549 > 上限 1543；`slot-reasoner.test.ts`、`path-jail.ts` 等越线（e8c5384 等近期提交累积） | 抽模块/压缩而非抬 ceiling：`path-jail.ts` 复用 `nearestExistingAncestorAsync`；`slot-reasoner.test.ts` 抽 `tests/fixtures/slot-reasoner.harness.ts`（389→336 行）；`agent-loop.service.ts` 合并 import、删包装、压链式调用（保留 `withWorkspace` 原样以满足 `tests/self-upgrade/project-instructions.test.ts` 的机械断言），最终 1542 ≤ 1543；全量 `[PASS]`（1049 文件 0 越线） |
| `static`：`ui-static` 硬编码颜色 + token hash 不匹配 | `client/src/styles/app.css` 在 e8c5384 追加了重复段落（含 GBK 乱码副本与裸 `rgba`）；另 `4ddefc2` 有意修改 `--c-bg-inset`/`--c-shimmer` 但未更新 design-tokens 基线 | 删除乱码/重复块，硬编码色改为设计令牌（`var(--c-accent-subtle)` 等）；确认令牌改动为有意后 `node scripts/check-ui-static.mjs --update-baseline` 重锚基线；`npm run check:ui-static` 全过，`--self-test` 3/3 通过 |
| `client-e2e`：视觉基线像素差 4px | `SideRail.tsx` 宽度 `w-[72px]`→`w-[76px]` 在 e8c5384 双轨导航改版中引入，未更新 Linux 快照（836px→832px） | 用同版本 Playwright chromium-1255 `--update-snapshots` 更新 `client/e2e/__screenshots__/linux/visual-baseline.spec.ts/task-input-empty.png`；e2e 5 passed / 1 skipped（win32-only） |

### D-06（P2，供应链）旧 workflow 未锁定 action SHA

- `e2e.yml` 原为 `actions/checkout@v4`、`actions/setup-node@v4` 等可移动引用，无 `permissions` 约束。
- **修复**：`e2e.yml` 全部改为完整 commit SHA、加 `permissions: contents: read`、`persist-credentials: false`、
  harden-runner、固定 Node 22.22.3；`ci.yml`/`nightly.yml`/`release.yml` 全量沿用同一组 SHA 锁定。
- **验证**：4 个 workflow YAML 通过解析（jobs 完整），见 §5。

## 3. 交叉热点 Top 20（优先人工复核清单）

同一函数同时命中逻辑侧（A）与质量侧（B）规则；分数越高越该拆分/补测。**分诊结论**：Top 20 中没有发现新的
确定性逻辑错误（抽读 `http-request.tool.ts` handler、`fs-read.tool.ts` handler、`effect-preview.ts`、
`test-run.tool.ts` 等实现，其边界处理、SSRF/重定向剥凭据、截断、清理逻辑均有明确注释与既有测试覆盖）；
它们主要是**复杂度/可维护性风险**，建议按「抽纯函数 + 增加表驱动单测」逐步拆分，并在拆分时保持
`tests/self-upgrade/project-instructions.test.ts` 对 `agent-loop.service.ts` 的断言不被破坏。

| # | 位置 | 函数 | 圈复杂度 | 行数 | 逻辑侧规则（A） | 质量侧规则（B） | 分数 |
|---|---|---|---|---|---|---|---|
| 1 | `server/src/tools/builtin/http-request.tool.ts:64` | `handler` | 53 | 178 | L2Q-empty-catch, L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-long-function, Q2L-non-null-assertion | 1219 |
| 2 | `server/src/tools/builtin/fs-read.tool.ts:83` | `handler` | 68 | 204 | L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 340 |
| 3 | `client/src/components/product/ToolApprovalBar.tsx:40` | `ToolApprovalBar` | 38 | 297 | L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 304 |
| 4 | `server/src/tools/builtin/test-run.tool.ts:96` | `handler` | 36 | 200 | L2Q-empty-catch | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function, Q2L-any-escape, Q2L-non-null-assertion | 252 |
| 5 | `server/src/services/tools/effect-preview.ts:104` | `buildEffectPreview` | 49 | 168 | L2Q-empty-catch | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function | 245 |
| 6 | `server/src/services/tools/executor.service.ts:215` | `executeOne` | 48 | 217 | L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function, Q2L-boolean-chain | 240 |
| 7 | `server/src/services/agent/agent-loop.service.ts:514` | `runLoop` | 31 | 249 | L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function, Q2L-non-null-assertion, Q2L-long-line | 217 |
| 8 | `server/src/services/tx/checkpoint.service.ts:706` | `captureAfter` | 40 | 179 | L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 200 |
| 9 | `server/src/services/judge/judge.deep-target.ts:73` | `resolveDeepTarget` | 33 | 110 | L2Q-empty-catch | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 165 |
| 10 | `server/src/tools/builtin/fs-list.tool.ts:29` | `handler` | 25 | 113 | L2Q-await-in-loop, L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function, Q2L-non-null-assertion | 150 |
| 11 | `server/src/services/agent/call-resolver.ts:60` | `resolve` | 27 | 335 | L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function, Q2L-long-line | 135 |
| 12 | `server/src/services/model-sync/model-sync.service.ts:400` | `processModelsListResponse` | 27 | 81 | L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-many-params, Q2L-boolean-chain | 135 |
| 13 | `server/src/services/tx/checkpoint.service.ts:394` | `capture` | 26 | 143 | L2Q-empty-catch, L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-long-function | 130 |
| 14 | `server/src/services/fullstack-adapt/adapt-merge.service.ts:48` | `merge` | 24 | 87 | L2Q-empty-catch, L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-duplicate-block | 120 |
| 15 | `client/src/components/settings/ProviderZone.tsx:95` | `ProviderZone` | 29 | 327 | L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 116 |
| 16 | `server/src/services/agent/agent-finish.ts:65` | `finishRun` | 23 | 114 | L2Q-async-without-await, L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-long-function, Q2L-boolean-chain | 115 |
| 17 | `server/src/tools/builtin/tool-forge.tool.ts:210` | `handler` | 27 | 153 | L2Q-empty-catch, L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-long-function | 108 |
| 18 | `server/src/services/agent/agent-loop.service.ts:796` | `executeToolRound` | 35 | 234 | L2Q-promise-catch-swallow | Q2L-high-cyclomatic, Q2L-long-function | 105 |
| 19 | `server/src/services/judge/judge.service.ts:325` | `judgeDeep` | 24 | 102 | L2Q-empty-catch | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function | 96 |
| 20 | `server/src/services/model-sync/model-sync.service.ts:80` | `fetchOnce` | 23 | 95 | L2Q-await-in-loop | Q2L-high-cyclomatic, Q2L-deep-nesting, Q2L-long-function | 92 |

## 4. 高命中规则的人工抽检（真实 bug vs 良性）

### 4.1 `L2Q-empty-catch`（107 条 P1）

逐文件统计后抽样核查核心路径（checkpoint / mcp-manager / file-batch / http-request / test-run / effect-preview /
tool-discipline / approval-secret / monotonic-gate / stale-run-reaper 等 20+ 处）：

- **全部抽检样本都带有明确理由注释**，属于有意的 best-effort 语义：如
  `try { await transport.close(); } catch { /* best-effort */ }`（MCP 连接清理）、
  `try { chmodSync(file, 0o600); } catch { /* Windows no-op，失败不致命 */ }`（权限收紧）、
  `try { await unlink(tmp); } catch { /* 临时报告清理失败不影响判定 */ }`（test-run finally）、
  `try { JSON.parse(text) } catch { /* keep raw text */ }`（http-request）、
  `try { mkdir(blobRoot); chmod(...) } catch { /* 权限收紧失败不阻断快照 */ }`（checkpoint）。
- **结论**：无证据表明存在「静默吞错导致状态不一致」的真实 bug；该 107 条作为质量债保留（P1 略偏严，
  引擎后续可考虑对「catch 体内有解释注释」降级为 P2/P3，避免稀释 P1 信噪比——**这是规则演进建议，不在本次擅自改基线**）。
- 仍然值得排期的两处：`client/src/App.tsx:27`、`client/src/lib/storage.ts` 的 localStorage 读写失败是否应提示用户，
  属于产品体验决策，不算逻辑错误。

### 4.2 其余高 P2/P3 规则抽检

| 规则 | 抽检结论 |
|---|---|
| `L2Q-reduce-no-initial`（1 条：`shadow-verdict.parser.ts:71`） | **良性**：`candidates.length === 0` 已提前返回 absent，非空数组 `reduce((a,b)=>...)` 安全 |
| `L2Q-parseint-no-radix`（2 条：`ModelMarket.tsx:310/318`） | **良性**：`<input type="number">` 的十进制值，不存在 `0x` 前缀输入 |
| `L2Q-sort-no-comparator`（20 条） | 抽检 `schema-tables.ts:26`（表名去重排序，字符串）、`json-format.tool.ts:38`（对象键排序，稳定序列化/digest 语义），均为**有意使用默认字典序**；未发现对数字数组排序误用（若后续新增需按规则提示传比较器） |
| `L2Q-await-in-loop`（57 条） | 绝大多数是**语义必须串行**：SSE/流解析 `for(;;)`、重试循环、按顺序恢复快照、逐文件落盘、`Promise.all` 分批；`executor.service.ts:199` 是 `PARALLEL_LIMIT` 分批并发（有界并行），非缺陷。建议保留为 P2 复核提示，不批量改 |
| `Q2L-any-escape`（32 条） | 集中在 `plugins.controller.ts`、`rsi-overview.service.ts`、Monaco 类型桥接与测试文件；属于已知类型边界，建议排期收敛（非阻断） |
| `Q2L-dead-top-level`（12 条） | 需要结合框架约定复核（部分导出供外部/测试使用），未确认到真实死逻辑 |
| `L2Q-todo-debt`（1 条） | 单条提示，不构成缺陷 |

## 5. 测试与门禁实跑记录（2026-12-17，本机 Linux）

| 检查 | 命令 | 结果 |
|---|---|---|
| server 单元测试 | `npm run test:unit`（server） | **exit 0**（281 测试文件 / 2279 passed，1 skipped，34.7s） |
| server 集成/验收 | `npm run test:integration`、`npm run test:acceptance`（含 file-size 棘轮、self-upgrade 断言） | 通过（修复 `withWorkspace` 迁移回退后重跑 67 passed / 63 passed） |
| server 类型检查 | `npm run typecheck` | 通过 |
| client 单元测试 | `npm run check:coverage`（client） | 325 passed，覆盖率地板通过 |
| client lint | `npm run lint`（eslint 9 + typescript-eslint + react-hooks） | 0 errors / 11 warnings（存量 hooks 规则冲突已按配置关闭，豁免与 ui-static 对齐） |
| client 静态 UI 门禁 | `npm run check:ui-static` + `--self-test` | 全过；自测 3/3 变红通过 |
| client e2e（Playwright） | `npx playwright test`（chromium-1255） | 5 passed / 1 skipped（win32-only） |
| 行数棘轮 | `node scripts/check-file-size.mjs` | `[PASS]` 1049 文件 / 0 越线（上限 300 行，存量豁免 92 件） |
| 架构漂移/评估配置 | `check-arch-drift.mjs`、`check-eval-config.mjs` | 均通过 |
| 双向审查门禁 | `cross-review.mjs --gate` | exit 0，新增违规 0（基线已建立） |
| Docker 构建 | `docker build --build-arg GIT_COMMIT=localdevtest -t codelens:ci-test .` | 成功（多阶段 buildx，镜像体积压缩、仅生产依赖） |
| 容器健康检查 | `docker run` + `curl /api/health` | `status=ok`、`db.ok=true`、`sandbox.writable=true`、`gitCommit=localde`、uid=1000 |
| 健康探针 | `deploy/monitoring/health-probe.sh`（正常/端口关闭/commit 对比） | 输出指标正确；`commit_mismatch` 在 sha 不一致时为 1、一致时为 0 |
| workflow YAML | PyYAML 解析 4 个 workflow | 全部通过，jobs 列表完整 |

已知遗留（非本次改动引入）：

- 仓库既有 `npm test` 之外的 `test:acceptance` 部分用例依赖本机环境（自升级保护目录）；本次只保证与 CI 同口径的
  `test:unit` / `test:integration` / `test:ci-guards` / 棘轮 / lint / e2e 通过。
- 私有仓库 Free 账号无法通过 API 开启分支保护（403），补偿控制见 `CI-CD-PIPELINE.md` §5；
- 应用暂无原生 `/metrics`，监控以 `/api/health` 合成探测 + 主机指标为准（见 `MONITORING-ALERTING.md` §2 的后续建议）；
- `release.yml` 的 SSH 部署路径在本地无法真实连生产机演练，已完成静态语法/逻辑审查，首次上线请按
  `DEPLOY-RUNBOOK.md` §2 用 `mode=status` → 首次 `deploy` → `rollback` 的顺序演练一次。

## 5.1 GitHub Actions 首跑发现与修复（2026-12-17 晚，PR #5 实跑）

本地验证通过后推送 PR，真实 runner 上逐轮暴露并修复了以下问题（属「门禁/流水线自身」缺陷，与业务代码无关）：

| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| F-1 | `security` 的 gitleaks 红：`generic-api-key` | `client/scripts/ui-static-baseline.json` 的 `designTokensSha256`（64 位哈希）被按密钥误报 | 新增 `.gitleaks.toml`，`regexTarget = "line"` 仅豁免该键+哈希行；本地 gitleaks 8.24.3 复测 `no leaks found` |
| F-2 | `server-gates` 红：`check:suite-floor` exit 2（krsi 无法启动） | CI 无 Go，`krsi` 编译不出 | `actions/setup-go`(1.23.x, SHA 锁定) + `go build -C server/krsi -o /tmp/krsi .` |
| F-3 | `server-gates` 红：`check:tool-contract` `ERR_MODULE_NOT_FOUND: p-limit` | 根目录脚本 `scripts/assert-tool-registry-contract.mjs` 直接 `import 'p-limit'`，该包只在 `server/node_modules`；**本地同样复现**，此前被更早的 suite-floor 挡住未暴露 | 改为 `createRequire(new URL('../server/package.json', import.meta.url))('p-limit')`，不新增根依赖；本地 `check:tool-contract` 30 工具契约通过 |
| F-4 | `codeql` 红：`Resource not accessible by integration` | job 缺 `actions: read`，analyze 后读 workflow run 403 | permissions 补 `actions: read` |
| F-5 | `codeql` 红：`Code scanning is not enabled for this repository` | 私有仓库未开通 Code Scanning（GHAS 能力），SARIF 无法上传 | `analyze` 设 `upload: never` 保留完整扫描，SARIF 经 `codeql-sarif` artifact 留档（公开/购 GHAS 后去掉该参数即可恢复上传） |
| F-6 | `security` 红：`Dependency review is not supported on this repository` | 私有仓库无 GHAS 不支持 dependency-review-action | 步骤条件改为 `github.event.repository.private == false`（公开/购 GHAS 自动生效）；critical 依赖仍由 `npm audit` 阻断 |
| F-7 | `image` 首轮红：`docker.io` 解析 `node:22-alpine` 时 `connection refused` | runner 到 Docker Hub 的瞬时网络故障（重跑通过） | 无需改代码；重跑 job 验证 |
| F-8 | `image` 红：Trivy 门禁 1 项 CRITICAL（CVE-2026-137199） | 基础镜像 `node:22-alpine` 自带 npm 10.9.9 捆绑 `cross-spawn@7.0.6`（修复版 7.1.0）；应用依赖树自身已是 7.1.2（clean） | 运行时 RSI 会调用 npm/npx 不能删 npm → runtime 阶段在 `npm ci` **之后** `npm install -g npm@12.2.3`（固定版本），实测该包移除、npm/npx 可用、`/api/health` ok |

> 以上修复均已落入本分支（附 `.gitleaks.toml` 与 `Dockerfile` 更新），并同步到 `CI-CD-PIPELINE.md`。

## 6. 建议的后续排期（按价值排序）

1. **拆分 Top 5 交叉热点**（`http-request`/`fs-read` handlers、`ToolApprovalBar`、`test-run`、`effect-preview`）：
   抽纯函数 + 表驱动单测；拆完后用 `--update-baseline` 固化复杂度下降。
2. **收敛 `any` 与 `@ts-ignore`**（32 处）：先从 `plugins.controller.ts` 与 `rsi-overview.service.ts` 开始，定义 DTO 类型。
3. **为 `L2Q-empty-catch` 增加注释感知分级**：catch 体内有说明性注释的降为 P2/P3，让 P1 只保留真正静默吞错，
   提升门禁信噪比（需同步重锚基线）。
4. **补齐请求级可观测性**：nginx JSON access log → Loki，或应用加鉴权 `/metrics`，把 SLO 从合成探测升级到请求级错误率/延迟。
5. **分支保护升级**：GitHub Pro/Team 开启 Required checks（`ci-gate`）+ Rulesets，取消「约定式」合并。
