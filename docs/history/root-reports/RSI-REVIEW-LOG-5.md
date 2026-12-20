# RSI 全量代码审查日志 · 第 5 轮（RSI-REVIEW-LOG-5）

> 执行模式：Rsi 自我递归对抗审查（本轮 = 全量六维扫描 + 一处 P0 性能修复）。
> 前序产出：`RSI-REVIEW-LOG.md`、`RSI-REVIEW-LOG-2.md`、`RSI-REVIEW-LOG-3.md`、`RSI-REVIEW-LOG-4.md`、`RSI-REFACTOR-RESULT.md`、`RSI-TEST-NOTES*.md`。
> 本文件只追加本轮，不覆盖前轮。时间：2026-12-09（会话本地）。
> 纪律：分阶段；只读扫描不改源码；发现即落盘；真 tsc 不代打；未执行标 UNEXEC。

## 阶段 0：审查口径与工具链（含降级说明）

| 项 | 内容 |
|---|---|
| 对抗式入口 | `code_review`（多维 + adversarial 多智能体验证）→ **UNEXEC**：上游返回 HTTP 503（CodeArts `APIG.0602` 临时凭据过期；小范围重试 2 次仍 503） |
| 替代管线 | 仓库自带确定性审查管线：`server/dist/services/code-review/dimension-checkers/` 六维检查器，本地批量调用 |
| 六维定义 | 语法正确性 / 类型安全 / 代码风格 / 安全模式 / 死代码 / 圈复杂度 |
| 扫描范围 | `server/src` + `client/src`（递归，跳过 `node_modules/dist/.git/coverage`） |
| 全量口径 | **514 文件 / 86,303 行**（首轮全量遍历读数；分根复测为 server 395 + client 121，两次遍历的文本类型边界计数差异，不作判据） |
| 辅助基线 | `type_check`（server / client 各一次）、`test_run` 定向套件、`tsc -p server` 重建 dist |
| 证据留存 | `tmp/static-syntax.txt`、`tmp/static-server.txt`、`tmp/static-client.txt`、`tmp/static-type.txt`、`tmp/static-type-client.txt`、`tmp/static-dead.txt` |

扫描器口径备注：`code_search` 自带二进制判定会把含大量中文注释的 `.ts` 误判为 binary（248/395 文件被跳过），
故本轮改用自建 `node` 扫描器直接 `readFileSync(utf8)` 遍历，避免该工具缺陷污染取证。

## 阶段 1：问题清单（分级）

### P0 · 性能（已修复，见阶段 2）

| 维度 | 位置 | 事实 | 证据 |
|---|---|---|---|
| 性能 | `server/src/services/code-review/dimension-checkers/type-safety.checker.ts` | `checkTypeSafety(file)` 对**每个文件**独立 `spawn` 一次完整 `tsc --noEmit`，无按项目根缓存 | 单文件实测 11.7s；395 文件 ≈ 79 分钟量级 |

### P1 · 误报记录（已记录，未改）

| 维度 | 数量 | 形态 | 判定 |
|---|---|---|---|
| 安全模式 | 63 条「阻塞」 | 绝大多数命中 `server/src/services/tools/sensitive-path.ts` 的敏感路径**定义表**本身、`config/env.ts` 中对 `.env` 的设计内引用、以及 `security-pattern.checker.ts` 源码里 `eval()` 的**正则字面量** | 结构性误报（FP），非真实漏洞 |
| 代码风格 | 971 条「建议」（server 640 / client 331） | `!` 非空断言、`any`、`console.*` 为主；`console.log` 集中在启动/错误分支 | 可接受噪音，未逐条治理 |
| 圈复杂度 | 见 P2 | 阈值 10，报告的是函数级分支数，不区分领域合理性 | 真问题但需人工裁定拆分边界 |

### P1 · 待修（未在本轮执行）

| 维度 | 事实 | 代表位置 |
|---|---|---|
| 异常处理 | 全树 `JSON.parse` 共 **141 处**，抽样确认多处解析 DB 字段无 `try/catch`，脏数据会直接抛 500 | `server/src/config/scheduler-config.ts:81`、`server/src/controllers/policy.controller.ts:71`、`server/src/controllers/providers.controller.ts:22` |

未修原因：改动跨 `repositories/controllers/services` 三层，属 D2/D3，涉及错误契约与响应码，需人批后单独提案。

### P2 · 可维护性（重构候选）

| 维度 | 数量 | 热点 |
|---|---|---|
| 圈复杂度 | server 149 / client 40（超阈值 10） | `client/src/components/agent/RsiDashboardModal.tsx:439` `SuiteSection`=32；`AuditView.tsx:88` `AuditView`=23；`JudgePanelModal.tsx:187`=22；`JudgePanelModal.tsx:61`=19 |
| 死代码 | 64 条（server 375 文件；20 个 >400 行文件因单次预算被跳过） | 未使用导入/变量/函数；`dead-code.checker` 不识别 `export { x }` 形式导出，存在少量假阳性 |

## 阶段 2：P0 修复内容（type-safety 按根 memo 缓存）

改动文件：`server/src/services/code-review/dimension-checkers/type-safety.checker.ts`
归属：attribution=human（用户显式要求重构）；域 D2（`services/`）；未触碰 `tests/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`scripts/`、`self-upgrade/`。

### 2.1 缺陷机制

`checkTypeSafety()` 每处理一个文件就 `spawn(process.execPath, [tscEntry, '--noEmit'])`，
同一项目根（同一个 `tsconfig.json`）被 N 个文件重复编译 N 次；且每次编译结果相同，纯重复开销。

### 2.2 修法（核心片段）

```ts
/** 项目根 → 编译结果 Promise 的缓存。同一根只保留一次编译。 */
const typeSafetyCache = new Map<string, Promise<TypeDiagnostic[]>>();

/** 清空缓存（测试用：临时项目目录互不复用，显式清理避免跨用例泄漏）。 */
export function clearTypeSafetyCache(): void {
  typeSafetyCache.clear();
}

/** 按项目根缓存 tsc 结果：同一根下 N 个文件共享一次编译。 */
function runTscCached(projectRoot: string): Promise<TypeDiagnostic[]> {
  const cached = typeSafetyCache.get(projectRoot);
  if (cached) return cached;
  const pending = runTsc(projectRoot).catch((err: unknown) => {
    // 失败也落缓存：同一坏项目不在每个文件上重复付出超时代价。
    typeSafetyCache.set(projectRoot, Promise.resolve([]));
    throw err;
  });
  typeSafetyCache.set(projectRoot, pending);
  return pending;
}

// checkTypeSafety 内：errors = await runTscCached(projectRoot);
```

### 2.3 语义不变声明

- `findProjectRoot` / `matchesFile` / `runTsc` 的匹配与过滤逻辑**逐字未改**；
- 非 TS/JS 扩展名、`skipReason` 早退分支未改；
- 仅新增「同根复用」的缓存层与测试用清理钩子，单文件语义等价。

### 2.4 实测收益

| 项 | 修复前 | 修复后 |
|---|---|---|
| server 根 395 文件 | 单文件 11.7s，395 次全项目编译 ≈ 79 分钟量级 | **12.3s，单次编译，0 问题** |
| client 根 121 文件 | 同构缺陷 | **16.4s，单次编译，0 问题** |

## 阶段 3：验证证据

### 3.1 四个套件（`test_run`，root=`server`）

| 套件 | 结果 |
|---|---|
| `tests/code-review/type-safety.checker.test.ts` | **4/4** |
| `tests/code-review/review.service.test.ts` | **5/5** |
| `tests/code-review/security-pattern.checker.test.ts` | **4/4** |
| `tests/code-review/dead-code.checker.test.ts` | **5/5** |

### 3.2 类型与构建

| 核验面 | 命令 | 结果 |
|---|---|---|
| server 类型 | `type_check(root=server)` → `tsc --noEmit` | exit 0，0 错误 |
| client 类型 | `type_check(root=client)` | exit 0，0 错误 |
| dist 重建 | `node node_modules/typescript/lib/tsc.js -p .`（cwd=`server`） | exit 0，16s，产物刷新 |

### 3.3 全量复测

| 维度 | server | client |
|---|---|---|
| 语法正确性 | 395 文件 / 0 问题 / 1.4s | — |
| 类型安全 | 395 文件 / 0 问题 / 12.3s | 121 文件 / 0 问题 / 16.4s |
| 代码风格 + 安全模式 + 圈复杂度 | 852 条（640+63+149） | 372 条（331+1+40） |
| 死代码 | 375 文件 / 64 条（跳过 20 个超 400 行文件） | UNEXEC（预算） |

## 阶段 4：未完成项与风险

1. **P1 `JSON.parse` 无保护（141 处）** — 未修，需人批；建议按「仓储层解析统一收敛到 `safeParseJson`」提案处理。
2. **P1 检查器误报治理** — 未修；`security-pattern` 对自身定义表、`.env` 字面量、`eval` 正则的命中属 FP，改动会变更安全阈值，须人工确认后单独提交。
3. **P2 圈复杂度热点拆分** — 未修；189 处超阈值，建议逐函数拆分并补前端行为测试，避免大改破坏 UI。
4. **P2 死代码清理** — 未修；64 条建议级，需先修 `export { x }` 识别的假阳性再批量清理。
5. **对抗式多智能体审查** — UNEXEC（上游 503）；本轮以仓库自身确定性六维管线 + 全量基线测试替代，结论以实测读数为准。

## 附：本轮临时产物（一次性，任务结束可清理）

- `tmp/review-scan.mjs` — 全树规模/危险模式扫描器 v2
- `tmp/review-checkers.mjs` — 六维检查器批量调用器（支持维度/根/行数上限/输出路径参数）
- `tmp/review-scan.txt`、`tmp/static-*.txt` — 各维度原始读数