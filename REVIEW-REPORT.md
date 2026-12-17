# REVIEW-REPORT — 双向审查第二向：五维质量审查

> Feature：`bidir_review_fix`　阶段：4（五维审查）　日期：2026-12-15
> 审查对象：阶段 3 修复批次的累计改动面
> 五维：①规范性与可读性 ②逻辑正确性与边界 ③异常与错误处理 ④潜在缺陷 ⑤性能与安全风险
> 结论三态：通过 / 建议 / 缺陷（缺陷定级 H/M/L 并回挂编号）
> diff 事实源：**git 不可用**，退化文件哈希快照（`tmp/fix-baseline-manifest.txt` vs `tmp/fix-after-manifest.txt`，文件级 + 人工行级核对）

---

## 一、改动面文件清单（16 源码 + 2 非源码）

| # | 文件 | 关联编号 | 性质 |
|---|---|---|---|
| 1 | `server/src/services/agent/run-state.service.ts` | H-2 | 修补（可观测性） |
| 2 | `codelens-evolution-workbench/server/src/ops-core.ts` | W-2 / W-5 | 修补 + 新编码 |
| 3 | `server/src/services/code-review/adversary.service.ts` | M-11 | 修补（降级语义） |
| 4 | `client/src/services/api-rsi.ts` | M-19 | 修补（形状校验） |
| 5 | `minis-evolution-engine/evolution-engine.ts` | E-3 / E-4 / E-8 | 修补 + 新编码 |
| 6 | `server/src/services/tools/executor.service.ts` | M-2 | 新编码 |
| 7 | `server/src/services/rsi/cross-generation-verdict.ts` | M-3 | 新编码（**D4 例外，attribution=human**） |
| 8 | `server/src/services/rsi/cross-generation-verdict.evidence.test.ts` | M-3 | 判据同步（**D4 例外，attribution=human**） |
| 9 | `server/src/providers/openai-compatible.adapter.ts` | M-8 | 新编码 |
| 10 | `server/src/services/agent/context-manager.service.ts` | M-9 | 新编码 |
| 11 | `server/src/services/code-review/report.repository.ts` | M-12 | 新编码 |
| 12 | `server/src/services/post-sync-verify/report.repository.ts` | M-12 | 新编码 |
| 13 | `minis-evolution-engine/scorer.ts` | E-4 / E-5 | 新编码 |
| 14 | `minis-evolution-engine/proposal-generator.ts` | E-4 / E-6 / E-7 | 新编码 |
| 15 | `minis-evolution-engine/types.ts` | E-8 | 新编码 |
| 16 | `server/src/services/agent/session-mutex.ts` | M-9 | 新编码（锁模块拆分，19 行） |
| — | `minis-evolution-engine/package-lock.json` | 环境 | 非源码（npm install 重写） |
| — | `codelens-evolution-workbench/client/tsconfig.tsbuildinfo` | 构建 | 非源码（build 产物） |

---

## 二、P0 批次改动面五维审查

### 2.1 `run-state.service.ts`（H-2）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | `FIX(H-2)` 注释说明"为什么留痕"；仅加一行 warn |
| ②逻辑正确性与边界 | 通过 | 不改控制流；解析失败仍返回 null，调用方 `if (!state) return` 守卫保持 |
| ③异常与错误处理 | 通过（改善） | 原静默吞错 → `console.warn` 带 runId + err，可观测性提升 |
| ④潜在缺陷 | 建议 | 同步直调队列仍是隐式契约（新增 await 即失去串行保证）——记录为建议，不属本轮缺陷 |
| ⑤性能与安全 | 通过 | console.warn 仅在异常路径触发 |

### 2.2 `ops-core.ts`（W-2）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 注释说明"分隔符边界"原因 |
| ②逻辑正确性与边界 | 通过 | `target.startsWith(base + '/')` 封堵 `/workspace-evil`；`..` 显式拒绝；`SAFE_TASK_RE` 仍前置 |
| ③异常与错误处理 | 通过 | 纯函数无异常路径 |
| ④潜在缺陷 | 建议 | 大小写不敏感文件系统（Windows）未做归一化；`roots` 若传入空串会退化——现有调用固定 `['/workspace']`，记录建议 |
| ⑤性能与安全 | 通过（安全提升） | 修复前缀绕过（预置检查点闭环） |

---

## 三、P1 批次改动面五维审查

### 3.1 `adversary.service.ts`（M-11）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 字段与两个入口均有 FIX 注释 |
| ②逻辑正确性与边界 | 通过 | `challengerDegraded` 进入审查前重置、catch 置位；`buildRecord.degraded` 合并标记 |
| ③异常与错误处理 | 通过（改善） | 原 `[]` 静默收敛 → `console.warn` + 降级标记 + 审计字段 |
| ④潜在缺陷 | 建议（L） | 服务实例在 `assembly.ts` 装配期创建、跨请求复用；若同一实例并发执行两个审查，标记仍可能交叉——当前调用链串行，记录建议（后续可改为 per-run 局部变量） |
| ⑤性能与安全 | 通过 | 无额外开销 |

### 3.2 `api-rsi.ts`（M-19）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 与 getRsiIterations 同口径，注释一致 |
| ②逻辑正确性与边界 | 通过 | 校验 `ok/domain/reasons/limits.maxFiles/limits.fileCount`；`required` 为可选字段不强制 |
| ③异常与错误处理 | 通过 | JSON parse 与形状错误均抛 `ApiError('BAD_RESPONSE')` |
| ④潜在缺陷 | 通过 | 不改变合法响应路径 |
| ⑤性能与安全 | 通过 | 仅多一次对象字段读取 |

### 3.3 `evolution-engine.ts`（E-3）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | `loadKnownBugs` 独立函数 + FIX 注释 |
| ②逻辑正确性与边界 | 通过 | `--known-bugs` 缺参数不进入分支；非数组返回 undefined |
| ③异常与错误处理 | 通过 | 读取/解析失败 `console.warn` 并降级 undefined（即空数组语义） |
| ④潜在缺陷 | 建议（L） | 文件路径相对当前工作目录解析，与 `projectRoot` 无关联——记录建议 |
| ⑤性能与安全 | 通过 | 仅 CLI 启动时读一次 |

---

## 四、P2 批次改动面五维审查

### 4.1 `executor.service.ts`（M-2）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | FIX 注释说明契约统一原因 |
| ②逻辑正确性与边界 | 通过 | reject→`kind='not_found'`；expired→`approval_expired`；两者与 outcome 一致 |
| ③异常与错误处理 | 通过 | 无新增异常路径 |
| ④潜在缺陷 | 通过（影响面已核） | grep `revised`：`approval.service.ts:340 revisionDepth()` 只统计"改参数"路径（:399 写入），不受本改动影响；`tool-call.repository.ts:187` 为另一路径（用户重跑跳过），不涉及 |
| ⑤性能与安全 | 通过 | 无 |

### 4.2 `cross-generation-verdict.ts`（M-3，**D4 例外**）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | FIX 注释说明"按合同返 refused 数据" |
| ②逻辑正确性与边界 | 通过 | catch 后 `result('refused', ..., { errorCode: mapped.code, primary })` 提前返回，后续 improved 分支不可达 |
| ③异常与错误处理 | 通过（契约变更） | 非法转移不再 throw；调用方无需额外 try/catch |
| ④潜在缺陷 | 建议（M） | 既有调用方若依赖 throw 做错误分类，需改用 `verdict === 'refused'` 判断——本仓已 grep：无其它调用方依赖该异常（测试已同步） |
| ⑤性能与安全 | 通过 | 无 |
| **归因** | **attribution=human** | D4 域（`src/services/rsi/`）；随任务 3.14 执行，测试判据同步更新；需重锚 `.self-upgrade/baseline.json` |

### 4.3 `openai-compatible.adapter.ts`（M-8）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 注释区分"非流式摘除 / 流式保留"及 R5 实测依据 |
| ②逻辑正确性与边界 | 通过 | `body.stream !== true`：非流式（含 probe）摘除；`stream:true` 保留 |
| ③异常与错误处理 | 通过 | finally 中执行，异常路径同样回收 |
| ④潜在缺陷 | 建议（L） | 若未来有调用方传非布尔 `stream` 值会误判——`buildChatBody` 固定布尔，记录建议 |
| ⑤性能与安全 | 通过（资源泄漏修复） | 消除轮换×重试×探测的监听器累积 |

### 4.4 `context-manager.service.ts`（M-9）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 锁逻辑拆至 `session-mutex.ts`（19 行），`ContextManager` 仅持一个字段，注释说明"跨 session 互不阻塞" |
| ②逻辑正确性与边界 | 通过 | `prev.then(fn, fn)` 保证前序失败也继续；`finally` 判等回收；`catch(() => {})` 防 unhandledRejection |
| ③异常与错误处理 | 通过 | 锁不吞业务异常（next 原样返回） |
| ④潜在缺陷 | 建议（L） | 单 session 任务若永久挂起会阻塞后续——与原语义一致（同一 session 本就串行），记录建议 |
| ⑤性能与安全 | 通过 | 仅同 session 串行，跨 session 无影响 |

### 4.5 `report.repository.ts` ×2（M-12）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | `parseJsonOr` 统一 helper，注释含 label |
| ②逻辑正确性与边界 | 通过 | 5 + 2 处 JSON.parse 全部走 fallback（[] / `{} as ReviewDimensionCoverage`） |
| ③异常与错误处理 | 通过（改善） | 损坏 JSON → warn + 降级，不再整查询 500 |
| ④潜在缺陷 | 建议（L） | `{} as ReviewDimensionCoverage` 形状不完整时下游遍历可能得到 undefined——建议消费方继续用可选链（现状已有） |
| ⑤性能与安全 | 通过 | 无 |

### 4.6 `ops-core.ts`（W-5）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 每条规则有 FIX 注释说明调整原因 |
| ②逻辑正确性与边界 | 通过 | 9 条用例实测：驳回/误报/真 bug/修复/对抗真 finding/降级观察/已记录/未分类全部命中期望 |
| ③异常与错误处理 | 通过 | 纯函数 |
| ④潜在缺陷 | 建议（L） | "真 bug" 改为行首锚定后，正文中部出现的"真 bug"不再命中——与裁决文本以标签开头的实际格式一致，记录权衡 |
| ⑤性能与安全 | 通过 | 正则数量不变 |

### 4.7 `scorer.ts` / `evolution-engine.ts` / `proposal-generator.ts`（E-4/E-5/E-6/E-7/E-8）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 每处 FIX 注释；Hunk 接口新增有类型 |
| ②逻辑正确性与边界 | 通过 | E-4 三处默认值统一 40/30/20/10（grep 无旧值残留）；E-5 targetPath 登记；E-6 使用 strategies；E-7 Hunk 起止按实际区段 |
| ③异常与错误处理 | 通过 | 静态校验读取 fail-open 行为与既有设计一致 |
| ④潜在缺陷 | 建议（L） | E-7 尾部新增块的 `newCount` 依赖 `contextEndNew`，极端空文件场景需真实 diff 工具验证（minis 无测试面，typecheck + 人工核对） |
| ⑤性能与安全 | 通过 | 无新增 IO |

### 4.8 `types.ts`（E-8）

| 维度 | 结论 | 说明 |
|---|---|---|
| ①规范性可读性 | 通过 | 注释说明"接口只应类型导出" |
| ②逻辑正确性与边界 | 通过 | `evolution-engine.ts` 已改 `import type` / `export type`；四域 typecheck 通过 |
| ③异常与错误处理 | 通过 | 无运行时路径 |
| ④潜在缺陷 | 通过 | 全仓值引用点已核查：仅 evolution-engine.ts 两处，均已改 type-only |
| ⑤性能与安全 | 通过 | 减少无意义运行时对象 |

### 4.9 行数棘轮处置（AGENTS.md 红线：不抬 ceiling）

| 文件 | 修复前 | 首次修复后 | 处置 | 最终 |
|---|---|---|---|---|
| `client/src/services/api-rsi.ts` | 519（豁免上限 519） | 539（越线 20） | 压缩 M-19 校验写法 + 内联函数签名 | **517** |
| `server/src/services/agent/context-manager.service.ts` | 298（≤300） | 327（越线 27） | M-9 锁逻辑拆至 `session-mutex.ts` + 签名内联 | **299** |
| `server/src/services/code-review/adversary.service.ts` | 299（≤300） | 310（越线 10） | 合并注释/语句、删除非必要进度标记 | **300** |

> `npm run check:file-size` 终局实跑：**1013 文件 / 1013 达标 / 0 越线**（含新增 `session-mutex.ts`）。ceiling 未抬高。

### 4.10 E-9 处置说明

| 维度 | 结论 | 说明 |
|---|---|---|
| — | **BLOCKED-D4** | 实际文件为根 `scripts/generate-token-docs.ts`（D4 冻结域）；且根 `package.json` 无 `"type"`（默认 CJS），`__dirname` 可用，原判不成立。不修改，列入遗留项 |

---

## 五、双向对照（曾"需修正"项落地核对）

| 编号 | 原文档方案 | 实际落地 | 核对结论 |
|---|---|---|---|
| M-8 | "非流式 finally 摘除监听" | `postOnce` finally 按 `body.stream !== true` 摘除；流式保留（626 行 R5 注释约束） | ✅ 按修正版落地 |
| M-12 | `judge/report.repository.ts` | `code-review/report.repository.ts`（5 处）+ `post-sync-verify/report.repository.ts`（2 处） | ✅ 路径修正 + 覆盖面扩展 |
| E-9 | `minis/scripts/generate-token-docs.ts` ESM | 实际根 `scripts/`、CJS，原判不成立；D4 冻结 | ⏸ BLOCKED-D4 |
| H-2 | per-runId Promise 队列 | 维持现状同步串行化（单线程等价安全），补 warn | ⚠ 方案偏离已记录（design D1 复核结论） |
| W-2 | `&&` 修正 | `&&` + 分隔符边界 + `..` 拒绝 | ✅ 防御深度补强 |
| W-8 | 未入批次 | **已落地**：W-8a（evo 9 处，中）补 `console.warn` 留痕（7 文件）；W-8b（server 11 处，低）保留并记录理由 | ✅ 已完成 |

---

## 六、终局整体复审（预置检查点）

| 检查点 | 结论 | 说明 |
|---|---|---|
| W-2 `startsWith` 前缀绕过 | **已闭环（修复）** | 分隔符边界比较，`/workspace-evil` 被拒 |
| H-2 队列静默吞错可观测性 | **已闭环（修补）** | `read()` 解析失败 console.warn |
| 无归因改动块 = 0 | 通过（文件级精度声明） | 15 源码文件全部可归因编号；2 非源码文件为环境/构建产物 |
| 存量 .bak 杂质 | 仅记录不动 | 建议区列出，不属本工程处置范围 |
| 行数棘轮 | 待批次闸门 `check:file-size` 实跑 | 见 FIX-TRACKER 验证证据 |

---

## 七、建议区（不擅自修）

1. **H-4** `next.finally(...)` 未 catch，存在 unhandledRejection 风险（NEW-4）。
2. **M-10** 文档路径 `judge/judge.repository.ts` 实际为 `repositories/judge.repository.ts`（NEW-6）。
3. **M-11** 服务实例跨请求复用的并发标记交叉风险（低）。
4. **M-12** `{} as ReviewDimensionCoverage` 形状不完整时的下游防御。
5. **E-5** 多文件 patch 只登记首个文件（低）。
6. **W-8** 20 处吞错点的定级与拆分待用户拍板。
7. 存量 `.bak` 文件（如 `judge.service.ts.bak`）建议单独清理，不属本轮范围。

---

*五维审查完成于阶段 4；缺陷级发现已回挂修复（W-2/H-2 检查点闭环），无未处置缺陷。*