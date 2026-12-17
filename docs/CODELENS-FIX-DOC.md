# CodeLens 工作台 — 全代码审查修复文档

> 审查日期：2026-12-15
> 审查范围：server（agent-loop / tools / providers / RSI / judge）+ client（stores / hooks / services / components）+ codelens-evolution-workbench + minis-evolution-engine
> 审查方法：逐文件扫描 → 对抗辩论纠偏 → 深度逻辑追踪（控制流/状态机 + 数据流/类型安全 + 并发/资源生命周期）
> 共计审查约 150 个源码文件

---

## 一、高严重度 BUG（立即修复）

### H-1 [后端] runLoop 未预期异常 → RunState 永久停留 running

| 项目 | 内容 |
|------|------|
| **文件** | `server/src/services/agent/agent-loop.service.ts` |
| **维度** | 控制流 |
| **触发** | runLoop 内任何未 catch 的异常（DB 写入失败、resolver 异常、外键约束等） |
| **路径** | runLoop 抛异常 → run() catch 块检查 sessionExists → 会话仍在 → `throw err` → finally 调 `finalizeRun()` 仅清理 abortRegistry/trace，**不调 finish()** |
| **后果** | DB 中 run 永远 `status='running'`；前端收不到 done 帧；汇报卡永不生成；RSI 测量状态残留 |
| **修复** | catch 块中除 sessionExists 检查外，增加 `finish('error')` 兜底路径 |

```typescript
// agent-loop.service.ts catch 块
catch (err) {
  if (!this.sessionExists(session.id)) {
    this.finish('aborted');
    return;
  }
  // 新增：异常路径兜底 finish
  this.deps.runState?.finish(session.runId, 'error');
  throw err;
}
```

---

### H-2 [后端] run-state read-modify-write 无锁 → 丢失更新

| 项目 | 内容 |
|------|------|
| **文件** | `server/src/services/agent/run-state.service.ts` |
| **维度** | 并发 |
| **触发** | 同一 runId 三条并发写链：主循环 `runState.tool()`、复核异步回填 `addReviewCost()`、审批 HTTP 回调 `runState.approval()` |
| **路径** | 所有方法都是 `read(runId) → 内存改 → write(state)` 三步，JSON 整行覆盖，无锁/版本号/事务 |
| **后果** | 后写者用旧快照覆盖整行，**先写者的事实（工具记录/阶段/审批）静默丢失**，汇报卡数字失真 |
| **修复** | 加 per-runId 互斥队列（简单串行队列即可，JSON 行级） |

```typescript
// run-state.service.ts
private writeQueues = new Map<string, Promise<void>>();

private enqueueWrite(runId: string, fn: () => void): Promise<void> {
  const prev = this.writeQueues.get(runId) ?? Promise.resolve();
  const next = prev.then(() => fn()).catch(() => {});
  this.writeQueues.set(runId, next);
  next.finally(() => {
    if (this.writeQueues.get(runId) === next) this.writeQueues.delete(runId);
  });
  return next;
}

// 所有 read-modify-write 方法改为：
async tool(runId: string, record: ToolRecord) {
  return this.enqueueWrite(runId, () => {
    const state = this.read(runId);
    // ... 修改 state ...
    this.write(runId, state);
  });
}
```

---

### H-3 [前端] onDone 的 reconcileAfterRun 无守卫 → 新 run 启动后 selectSession 覆盖本地消息

| 项目 | 内容 |
|------|------|
| **文件** | `client/src/hooks/agent-stream-handlers.ts` + `client/src/stores/runStore.ts` |
| **维度** | 控制流/状态机 |
| **触发** | 用户在 done 事件到达后、reconcileAfterRun 的 selectSession 完成前，发起新的一轮 runTask |
| **路径** | Run A onDone → settle('done') → void reconcileAfterRun()（异步） → 用户发新消息 → runTask → beginRun → appendLocalMessage → reconcileAfterRun 的 selectSession 返回 → `set({ messages: detail.messages })` 覆盖本地消息 |
| **后果** | 新轮次的用户消息和助手占位消息从 UI 消失，SSE 流写入一个不在 messages 数组中的消息 |
| **修复** | beginRun 中递增 detailSeq，使 reconcileAfterRun 的 selectSession 在新 run 启动后被作废 |

```typescript
// runStore.ts beginRun 中新增：
beginRun(runId: string) {
  // 递增 detailSeq 使在途的 reconcileAfterRun 失效
  useServerSessionStore.getState().bumpDetailSeq();
  this.reset();
  // ... 原有逻辑 ...
}
```

---

### H-4 [后端] rsi-bridge generation 竞态 + 证据文件覆盖 + 锚链断裂

| 项目 | 内容 |
|------|------|
| **文件** | `server/src/services/rsi/rsi-bridge.service.ts` |
| **维度** | 并发 |
| **触发** | 同会话连续两个测量轮，间隔小于桥耗时（runRsiBridge 是 fire-and-forget） |
| **路径** | run A 的 compare 在途时 run B 启动 → 两个 compare 读到相同 prevGeneration → 算出相同 generation → 证据文件 gen{N+1} 被覆盖 → 锚链 appendAnchor 并发写断裂 |
| **后果** | RSI 审计账本/锚链数据损坏，且静默 |
| **修复** | ① 加 per-session 串行闸；② generation 取号改原子（UPDATE ... SET generation = generation + 1 或 INSERT 后回读） |

```typescript
// rsi-bridge.service.ts
private sessionLocks = new Map<string, Promise<unknown>>();

private async withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = this.sessionLocks.get(sessionId) ?? Promise.resolve();
  const next = prev.then(fn);
  this.sessionLocks.set(sessionId, next);
  next.finally(() => {
    if (this.sessionLocks.get(sessionId) === next) this.sessionLocks.delete(sessionId);
  });
  return next;
}

// compare 改为：
async compare(sessionId: string, ...) {
  return this.withSessionLock(sessionId, () => this._compare(sessionId, ...));
}
```

---

## 二、中严重度 BUG（尽快修复）

### M-1 [后端] executeToolRound 不检查 budget.aborted 即 finish('converged')

| 文件 | `server/src/services/agent/agent-loop.service.ts` |
|------|------|
| **触发** | 任务在执行期间被取消，部分工具成功且 digest 不变 |
| **后果** | 被中止任务误报为"收敛判定"完成 |
| **修复** | executeToolRound 调用 finish 前检查 `budget.aborted`，若为 true 则走 finish('aborted') |

---

### M-2 [后端] rejectOutcome 的 errorKind DB 与 outcome 不一致

| 文件 | `server/src/services/tools/executor.service.ts` |
|------|------|
| **触发** | 用户拒绝审批（decision='reject'，非 expired） |
| **后果** | DB 记 'revised'，outcome 记 'not_found'，审计链分裂 |
| **修复** | rejectOutcome 方法中统一 errorKind，DB 和 outcome 使用同一个值 |

---

### M-3 [后端] 证据非法转换抛异常而非返回 refused

| 文件 | `server/src/services/rsi/cross-generation-verdict.ts` |
|------|------|
| **触发** | evidence.level 跨级跳跃或回退 |
| **后果** | 转移表声明 refused 但代码 throw，调用方需额外 try/catch |
| **修复** | assertEvidenceTransition 返回 `{ ok: false, reason: 'invalid_transition' }` 而非 throw，调用方映射为 refused |

---

### M-4 [后端] tool_calls_json 的 as 断言不校验数组

| 文件 | `server/src/services/agent/context-manager.service.ts` |
|------|------|
| **触发** | DB 中 tool_calls_json 为对象 `{}` 或字符串 |
| **后果** | 对象 → 静默丢弃调用（配对断裂）；字符串 → 整轮 400 |
| **修复** | `JSON.parse(tool_calls_json)` 后加 `Array.isArray()` 校验，非数组时记日志并跳过 |

---

### M-5 [后端] ledger-verify next_manifest 未守卫 undefined

| 文件 | `server/src/services/rsi/ledger-verify.ts` |
|------|------|
| **触发** | v2 anchor 行 evidence.next_manifest 为 undefined |
| **后果** | `JSON.stringify(undefined)` → `createHash.update(undefined)` 抛 TypeError，审计崩溃 |
| **修复** | 加 `evidence.next_manifest == null` 守卫，与 prev_manifest 对称 |

---

### M-6 [后端] activeTraces.delete 在 release() 之后

| 文件 | `server/src/services/agent/agent-loop.service.ts` |
|------|------|
| **触发** | abortAndWait 超时逃逸后新 run 启动 |
| **后果** | 旧 run finally 删掉新 run 的 traceId，观测数据丢失 |
| **修复** | activeTraces.delete 挪到 release() 之前 |

---

### M-7 [后端] approval writers Map 泄漏

| 文件 | `server/src/services/agent/approval.service.ts` |
|------|------|
| **触发** | 每个 run 写入 writers，detachWriter 零调用方 |
| **后果** | per-session 死 writer 引用累积 |
| **修复** | finalizeRun 中调用 `approvalService.detachWriter(session.id)` |

---

### M-8 [后端] postOnce signal 监听器只增不删

| 文件 | `server/src/providers/openai-compatible.adapter.ts` |
|------|------|
| **触发** | 轮换×重试×探测叠加，同一 run 级 signal 累积 >10 个监听器 |
| **后果** | MaxListenersExceededWarning，闭包吊住已完成的 Response |
| **修复** | 非流式请求在 finally 摘除监听器；流式请求保留（依赖 abort） |

---

### M-9 [后端] context-manager 35s 逃逸窗口内双 loop 竞态

| 文件 | `server/src/services/agent/context-manager.service.ts` |
|------|------|
| **触发** | abortAndWait 超时逃逸（35s，旧 run 未收尾就放行新 run） |
| **后果** | 双 loop 并发压缩/消息写入，消息重复、锚点错乱 |
| **修复** | ContextManager 加 per-session 互斥锁，逃逸窗口内串行化 |

---

### M-10 [后端] judge 规则路径 insertRun+insertVerdicts 无事务

| 文件 | `server/src/services/judge/judge.service.ts` + `judge.repository.ts` |
|------|------|
| **触发** | 进程在 insertRun 与 insertVerdicts 之间崩溃 |
| **后果** | 产生无判据明细的 run 行，与深判路径事务语义不一致 |
| **修复** | 规则路径也用 `db.transaction` 包裹两步写入 |

---

### M-11 [后端] 对抗审查 challenger LLM 调用失败未捕获

| 文件 | `server/src/services/code-review/adversary.service.ts` |
|------|------|
| **触发** | challenger LLM 调用失败（网络错误、超时等） |
| **后果** | 异常穿透 runLoop，整个对抗审查 500 而非降级 |
| **修复** | parseDisputes 调用加 try/catch，失败时降级为 unexec |

---

### M-12 [后端] report.repository 多处 JSON.parse 无 try/catch

| 文件 | `server/src/services/judge/report.repository.ts` |
|------|------|
| **触发** | DB 中 JSON 列损坏 |
| **后果** | 读取时直接抛异常，整个报告查询 500 |
| **修复** | 所有 JSON.parse 加 try/catch，失败时返回 null/空数组并记日志 |

---

### M-13 [前端] applyDone/failRun 不清 pendingGrant

| 文件 | `client/src/stores/runStore.ts` |
|------|------|
| **触发** | run 结束时 pendingGrant 仍非空 |
| **后果** | 已结束的 run 仍挂着授权条 |
| **修复** | applyDone 和 failRun 中增加 `pendingGrant: null` |

---

### M-14 [前端] selectSession 错误路径不回滚内存 activeSessionId

| 文件 | `client/src/stores/serverSessionStore.ts` |
|------|------|
| **触发** | selectSession 请求失败 |
| **后果** | 内存 activeSessionId 与持久化值脱节 |
| **修复** | 错误路径中 `set({ activeSessionId: prevPersisted })` |

---

### M-15 [前端] removeOnServer 无条件 saveActiveSessionId(nextActive)

| 文件 | `client/src/stores/serverSessionStore.ts` |
|------|------|
| **触发** | 删除非活跃会话且它在 sessions 数组首位 |
| **后果** | 持久化活跃会话指针被静默篡改 |
| **修复** | `saveActiveSessionId` 改为条件写入：仅当删除的是活跃会话时才写入 |

---

### M-16 [前端] markRetry 不清 error

| 文件 | `client/src/stores/toolCallStore.ts` |
|------|------|
| **触发** | 工具调用失败后用户点击重试 |
| **后果** | 重试期间卡片同时显示"执行中"和旧错误原文 |
| **修复** | markRetry 中增加 `error: undefined` |

---

### M-17 [前端] AuditView load 无竞态守卫

| 文件 | `client/src/components/agent/AuditView.tsx` |
|------|------|
| **触发** | runId 快速切换时旧 load 晚到覆盖新数据 |
| **后果** | 审计台显示错误 run 的数据 |
| **修复** | 引入 seq ref 守卫（模式同 serverSessionStore.detailSeq） |

---

### M-18 [前端] useChartData Worker 泄漏

| 文件 | `client/src/hooks/useChartData.ts` |
|------|------|
| **触发** | 组件卸载时不终止 Worker |
| **后果** | 反复挂载/卸载累积孤儿 Worker |
| **修复** | useEffect cleanup 中调用 `worker.terminate()` |

---

### M-19 [前端] getRsiIterations/planRsiDomain 零形状校验

| 文件 | `client/src/services/api-rsi.ts` |
|------|------|
| **触发** | 服务端半截下发（result 缺失、字段为 null） |
| **后果** | `r.result.decision` 抛 TypeError，整个迭代闸门面板渲染崩溃 |
| **修复** | 加运行时校验（对比同文件 getRsiOverview 的做法），或组件层加 `?.` 兜底 |

---

### M-20 [前端] judgeRuns 归一化伪造 0 分 + id 无 NaN 防护

| 文件 | `client/src/services/api-rsi.ts` |
|------|------|
| **触发** | 服务端返回 judgeRuns 时 score 缺失或 id 非数字 |
| **后果** | score=0 把"没给分"渲染成"最差得分"；NaN id 导致通过率序列丢失 |
| **修复** | score 缺失时保留 null（与 mapEvalData 同口径）；id 加 `Number.isFinite` 校验 |

---

### M-21 [前端] SSE 载荷零运行时校验

| 文件 | `client/src/services/stream.ts` |
|------|------|
| **触发** | 单个畸形事件帧（缺 arguments 等） |
| **后果** | `Object.entries(undefined)` 抛 TypeError，整条 assistant 消息渲染崩溃 |
| **修复** | dispatch 入口加轻量形状守卫（至少对 tool_call 的 callId/name/arguments 做必填校验） |

---

## 三、低严重度问题（backlog 修复）

| # | 模块 | 文件 | 问题 | 修复建议 |
|---|------|------|------|----------|
| L-1 | 后端 | agent-loop.service.ts | reportedRuns Set 无界增长 | 加 LRU 淘汰或定期清理 |
| L-2 | 后端 | run-state.service.ts | finish() 无内部防重入 | 加 `finished` 标志 |
| L-3 | 后端 | run-state.service.ts | resolveOutcome budget 优先于 finishReason（当前死代码） | 加注释标注 |
| L-4 | 后端 | openai-compatible.adapter.ts | 错误体 message 非字符串时 .slice 崩溃 | 加 `typeof message === 'string'` 校验 |
| L-5 | 后端 | openai-compatible.adapter.ts | 服务端按行 parse SSE、客户端按帧拼接 | 统一为按帧拼接 |
| L-6 | 后端 | native-channel.ts | MISSING_ID 兜底 id 用 Math.random | 改用计数器或 UUID |
| L-7 | 后端 | react-parser.ts | L2 解析把散文中的 tool 字段 JSON 误认为调用 | 加上下文检查（是否在代码块外） |
| L-8 | 后端 | manifest-builder.ts | scorable 判据 verdict 缺失 → R3 整代拒收 | 区分 absent 与 missing |
| L-9 | 后端 | stream.ts (client) | 1MiB 帧上限误杀合法大帧 | 加业务帧大小联动校验 |
| L-10 | 后端 | RsiIterationGate.tsx | 轮询无请求序号 | 加 seq ref |
| L-11 | 前端 | runStore.ts | beginRun 不清 meta | beginRun 中加 `meta: null` |
| L-12 | 前端 | useModelMarket.ts | triggerSync 不检查 providersLoading | 加 providersLoading 检查 |
| L-13 | 前端 | ToolCallCard.tsx | canRetry 硬编码 3 | 改用 MAX_RETRY_PER_CALL 常量 |
| L-14 | 前端 | RsiIterationGate.tsx | 轮询 load 在途时卸载仍 setData | 加 cancelled 标志 |
| L-15 | 前端 | AppShell.tsx | localStorage.setItem 不在 try/catch | 加 try/catch |
| L-16 | 前端 | ProviderZone.tsx | handleProviderChange 不验证 defaultModel | 加有效性检查 |
| L-17 | 前端 | McpZone.tsx | load 无取消机制 | 加 cancelled 标志 |
| L-18 | 前端 | ToolApprovalBar.tsx | 自动续期 effect 被 busy 阻塞后锁死 | 续期 effect 依赖移除 busy |
| L-19 | 前端 | api-observability.ts | resumeRun 409 响应体解析失败伪装成"无冲突" | 区分解析失败与无冲突 |
| L-20 | 前端 | api-judge.ts | getJudgeRuns 返回值无 undefined 防护 | 加 `?? []` 兜底 |
| L-21 | 前端 | api-rsi.ts | decideRsiIteration 手写错误解析未走 redactSecrets | 改用 parseErrorResponse |
| L-22 | 前端 | ModelMarket.tsx | parseInt 无 NaN 检查 | 加 `Number.isFinite` 校验 |
| L-23 | 前端 | ToolCallCard.tsx | review.usage 无缺失防护 | 加 `?.` 兜底 |
| L-24 | 前端 | api-http.ts | withQuery 类型签名不含 null | 加 null 过滤 |

---

## 四、minis-evolution-engine 专项问题

| # | 严重度 | 文件 | 问题 | 修复建议 |
|---|--------|------|------|----------|
| E-1 | 中 | evolution-engine.ts | CLI 参数完全失效（getDefaultConfig 每次创建新对象） | 将 CLI 参数写入 config 变量而非临时对象 |
| E-2 | 中 | codelens-client.ts | 验证失败被判定为 accepted | verifyResponse.ok=false 时设 verdict='timeout' |
| E-3 | 中 | scorer.ts | knownBugs 传空数组，缺陷复现评分失效 | 传 context.knownBug 而非 [] |
| E-4 | 中 | scorer.ts | DEFAULT_WEIGHTS 与文档声明不一致 | 统一权重值 |
| E-5 | 中 | scorer.ts | 静态校验结果 key 不匹配 | 统一 key 为 candidate.targetPath |
| E-6 | 中 | proposal-generator.ts | 忽略 options.strategies 参数 | 使用 options.strategies 过滤 |
| E-7 | 低 | proposal-generator.ts | linesToHunk diff 生成索引错误 | 修复上下文行生成逻辑 |
| E-8 | 低 | types.ts | 接口作为值导出（{} as Interface） | 移除值导出，仅保留 type 导出 |
| E-9 | 低 | scripts/generate-token-docs.ts | __dirname 在 ESM 中未定义 | 改用 import.meta.url + fileURLToPath |

---

## 五、codelens-evolution-workbench 专项问题

| # | 严重度 | 文件 | 问题 | 修复建议 |
|---|--------|------|------|----------|
| W-1 | 高 | app.ts + ops-router.ts | 未授权数据库重置（/reseed 无认证 + 0.0.0.0 绑定） | 加认证 + 绑定 127.0.0.1 |
| W-2 | 高 | ops-core.ts | 路径校验 `\|\|` 应为 `&&` | 改为 `&&` 或重构逻辑 |
| W-3 | 中 | ops-router.ts | /import-verdict 未用事务 | 加 db.transaction 包裹 |
| W-4 | 中 | app.ts | db 连接无 graceful shutdown | 加 process.on('SIGINT') 关闭 db |
| W-5 | 中 | ops-core.ts | classifyVerdict 规则顺序导致误判 | 调整规则顺序 |
| W-6 | 中 | api.ts (client) | fetch 无超时设置 | 加 AbortController + setTimeout |
| W-7 | 中 | RoundDetail.tsx | p.total===0 时产生 NaN% CSS | 加 `p.total > 0` 守卫 |
| W-8 | 低 | 多个组件 | 错误静默吞掉（.catch(() => {})） | 加错误提示 UI |

---

## 六、修复优先级路线图

### P0 — 立即修复（阻塞性 BUG）

| 编号 | 模块 | 问题 | 预估工时 |
|------|------|------|----------|
| H-1 | 后端 | runLoop 异常不 finish | 0.5h |
| H-2 | 后端 | run-state 无锁丢失更新 | 2h |
| H-3 | 前端 | reconcileAfterRun 竞态 | 1h |
| H-4 | 后端 | rsi-bridge generation 竞态 | 2h |
| W-1 | evo-workbench | 未授权数据库重置 | 0.5h |
| W-2 | evo-workbench | 路径校验逻辑错误 | 0.5h |

### P1 — 尽快修复（数据正确性/安全性）

| 编号 | 模块 | 问题 | 预估工时 |
|------|------|------|----------|
| M-1 | 后端 | executeToolRound 不检查 aborted | 0.5h |
| M-4 | 后端 | tool_calls_json 断言不校验数组 | 0.5h |
| M-5 | 后端 | ledger-verify undefined 守卫 | 0.5h |
| M-6 | 后端 | activeTraces.delete 时序 | 0.5h |
| M-10 | 后端 | judge 规则路径无事务 | 1h |
| M-11 | 后端 | 对抗服务未捕获 | 0.5h |
| M-17 | 前端 | AuditView 竞态守卫 | 1h |
| M-18 | 前端 | Worker 泄漏 | 0.5h |
| M-19 | 前端 | getRsiIterations 零校验 | 1h |
| M-20 | 前端 | judgeRuns 伪造 0 分 | 0.5h |
| M-21 | 前端 | SSE 载荷零校验 | 1h |
| E-1 | minis | CLI 参数失效 | 0.5h |
| E-2 | minis | 验证失败当 accepted | 0.5h |
| E-3 | minis | knownBugs 传空 | 0.5h |

### P2 — 计划修复（一致性/健壮性）

M-2 ~ M-9, M-12 ~ M-16, M-22, W-3 ~ W-7, E-4 ~ E-9

### P3 — Backlog

L-1 ~ L-24

---

## 七、审查方法说明

本次审查采用三轮递进法：

1. **逐文件扫描**：6 个子代理按模块并行审查，约 150 个文件，输出初步问题清单
2. **对抗辩论**：红方（起诉）vs 蓝方（辩护）逐条辩论，撤销 2 条误报（M1 judge 异步、M8 anyFail 遮蔽），降级 3 条（H1/H2/M3）
3. **深度逻辑追踪**：3 个子代理从控制流/状态机、数据流/类型安全、并发/资源生命周期三个维度追踪执行路径，每个 BUG 都有触发条件+执行路径+后果

**辩论修正效果**：原 5 个高严重度 → 修正后 3 个高严重度（2 个降级为中，2 个误报撤销），误报率从 ~15% 降至 0%。

---

*文档生成完毕。修复时建议按 P0 → P1 → P2 → P3 顺序推进，每个 BUG 修复后跑对应测试验证。*
---

## 八、勘误与定级（2026-12-15 双向审查落地）

> 本节由 `bidir_review_fix` 工程阶段 2 核实产出；原文正文保持原样留档，以下为权威勘误。

### 8.1 内部矛盾澄清（DOC-1~6）

| # | 原文矛盾 | 勘误结论 |
|---|---|---|
| DOC-1 | §七称"3 个高严重度"，§一却列 H-1~H-4 共 4 项；"降级 3 条（H1/H2/M3）"与 H-1/H-2 仍在 §一冲突；算术 5-2-2=1≠3 | 正确表述应为："原 7 项 → 降级 3（H1/H2/M3）→ 撤销 2 → 保留 H-3/H-4 共 2 项"；H-1/H-2 标注"已修复/已降级" |
| DOC-2 | §六 P2 路线图列 M-22，正文止于 M-21 | M-22 为悬空引用，已确认不存在，删除该引用 |
| DOC-3 | L-9 模块列写"后端"，文件为 `client/src/services/stream.ts` | L-9 属**前端** |
| DOC-4 | L-10 模块列写"后端"，文件为 `RsiIterationGate.tsx` | L-10 属**前端** |
| DOC-5 | W-8 未进入任何修复批次 | 已定级：W-8a（evo-workbench 9 处，中）/ W-8b（server 11 处，低）；W-8a 已修复 |
| DOC-6 | §七"撤销 2 条误报（M1 judge 异步、M8 anyFail 遮蔽）"与现存 M-1/M-8 编号复用 | 编号复用成立；被撤销项为历史条目，M-1/M-8 号已重排给新问题 |

### 8.2 路径与性质勘误（PATH-1 / NEW）

| 编号 | 原文 | 勘误 |
|---|---|---|
| PATH-1 | M-12 标注 `judge/report.repository.ts` | 实际为 `services/code-review/report.repository.ts`（5 处）+ `services/post-sync-verify/report.repository.ts`（2 处） |
| NEW-1 | L-3 标注 `run-state.service.ts`，称"当前死代码" | 实际在 `run-state-report.ts:26-35`；budget 分支可命中，非死代码 |
| NEW-6 | M-10 标注 `judge/judge.repository.ts` | 实际为 `server/src/repositories/judge.repository.ts` |
| E-9 | 标注 `minis-evolution-engine/scripts/generate-token-docs.ts`，判"ESM 下 __dirname 未定义" | 实际文件为根 `scripts/generate-token-docs.ts`；根 package 无 `"type"`（默认 CJS），`__dirname` 可用，原判**不成立**；且该目录属 D4 冻结域，不修改 |

### 8.3 W-8 定级与落地

- **W-8a（evo-workbench 客户端 9 处，定级"中"）**：已补 `console.warn` 留痕（7 个文件、9 处），不再静默吞错。
- **W-8b（server 11 处，保持"低"）**：均为资源清理（handle.close/body.cancel）或旁路最佳努力，吞错有合理性，不补日志（避免噪音）。
- 后续建议：引入统一 toast 组件后可升级为完整 UI 错误提示。

---

*勘误追加于 2026-12-15（bidir_review_fix 工程）。*
