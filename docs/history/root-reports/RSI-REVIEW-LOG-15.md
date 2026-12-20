# RSI 第十五轮审查交付日志

> 日期：2026-12-10
> 范围：计划写闸（`server/src/services/plan/plan-admission.ts`、`plan-write-context.ts`）与记忆保留策略（`server/src/services/memory/retention-policy.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe14 7/7、probe15 5/5 全部通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（写闸 fail-open，已修）

### P1-1 plan-admission 不校验活跃条目状态

- 位置：`plan-admission.ts` 的 `evaluatePlanAdmission`
- 发现：
  - `AdmissionItem` 明确带 `status` 字段，注释写明“仅 approved/running 等已认领状态可参与准入；draft 不算活跃”；
  - 旧实现只做 `items.find((it) => it.id === activeId)`，命中后直接进入 requested 比对；
  - `activeItemId` 可能来自旧快照/外部状态：计划已转 `done`/`cancelled` 后，只要 id 还在 items 里，写请求仍会被 `admitted`；
  - 即“状态字段存在但从未参与判定”，写闸在计划生命周期尾部失效。
- 处置：
  ```ts
  const activeItem = input.items.find((it) => it.id === activeId);
  if (!activeItem) return { allowed: false, reason: 'no-active-item' };
  // activeItemId 可能来自旧快照：计划已转 done/cancelled 后不能再放行写入。
  // status 字段存在就是为了这条判定，旧实现只查 id 不查状态，draft/done 也能过闸。
  if (activeItem.status !== 'approved' && activeItem.status !== 'running') {
    return { allowed: false, reason: 'no-active-item' };
  }
  ```
- 验证：`tmp/rsi-probe14.ts` 7/7 —— running/approved 放行；draft/done 拒绝；requested 不匹配 `item-unknown`；缺 requested `item-not-active`；非写工具 `not-a-plan-write`。
- 回归：`tests/plan-admission.test.ts` 12/12、`tests/plan-admission-criterion.test.ts` 8/8、`tests/plan-write-integration.test.ts` 10/10、`tests/plan.service.test.ts` 6/6 全绿。

### P1-2 plan-write-context 的「最近 50 条」截断导致跳过准入

- 位置：`plan-write-context.ts` 的 `buildPlanWriteContext`
- 发现：
  - 旧实现 `service.listBySession(sessionId, 50)` 取最近 50 条计划，再 `selectActiveItem`；
  - 会话计划超过 50 条且活跃条目较旧（例如长时间运行的 approved 条目 + 后续 50 条 done 条目）时，`selectActiveItem` 返回 null → 函数返回 `undefined`；
  - 调用方约定“无活跃条目 → 跳过计划准入”，于是写请求**直接放行**，写闸 fail-open。
  - 这不是“分页显示”问题，而是**准入上下文的查询必须覆盖全部活跃条目**。
- 处置：
  - 新增 `PlanRepository.listActiveBySession(sessionId)`：
    ```ts
    SELECT * FROM agent_plans WHERE session_id = ? AND status IN ('approved', 'running')
    ORDER BY created_at DESC, rowid DESC
    ```
  - `PlanService.listActiveBySession` 映射为视图；
  - `buildPlanWriteContext` 改用活跃查询，并保留 `selectActiveItem` 的 updatedAt/createdAt 选择语义：
    ```ts
    const actives = service.listActiveBySession(sessionId);
    const active = selectActiveItem(actives);
    if (!active) return undefined;
    return { items: actives.map((it) => ({ id: it.id, status: it.status })), activeItemId: active.id };
    ```
- 验证：`tmp/rsi-probe15.ts` 5/5 —— 50 条 done 计划中仍能查到旧活跃项；查询按 `status IN (...)` 而非分页；items 包含活跃项且状态正确；真无活跃项仍返回 `undefined`（历史行为不变）。
- 约束：`plan-write-context` 41 行、`plan-admission` 84 行，均低于 300 行上限。

---

## P3（性能/契约边缘）

### P3-1 retention-policy 的 O(n²) 淘汰收口

- 位置：`retention-policy.ts`
- 发现：`eligible.includes(record)` 对每条记录线性扫描，整体 O(n²)；记忆条数增长后是热点，且 `includes` 依赖对象引用，语义上也更适合 Set。
- 处置：
  ```ts
  const eligibleSet = new Set(eligible);
  for (const record of records) {
    if (!eligibleSet.has(record)) {
      evicted.push(record);
      evictedTokens += record.tokens;
    }
  }
  ```
- 验证：`src/services/memory/retention-policy.test.ts` 10/10 PASS（行为不变，仅复杂度下降）。

### P3-2 task-decomposer 的 `nodes.includes(dep)`（未改）

- 位置：`task-decomposer.ts:topoOrder`
- O(V×E)；且依赖不在 nodes 时静默过滤。`decompose` 已先校验未知依赖，属冗余防御。建议改 Set，并让独立调用方也得到显式错误。

### P3-3 `inInclude` 对 `path === dir` 不匹配（未改）

- 交付物路径正好等于目录（无尾斜杠）时会被漏掉；需先确认交付物是否允许目录级路径。

### P3-4 `toolName` 缺省按 `fs_write` 处理（未改）

- `evaluatePlanAdmission` 在 `toolName` 未传时按写工具处理，保守但可能误拒；可改为缺省即 `not-a-plan-write`，需核对所有调用点。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe14.ts`（写闸状态） | PASS（7/7） |
| `tmp/rsi-probe15.ts`（50 条截断） | PASS（5/5） |
| `tests/plan-admission.test.ts` | PASS（12/12） |
| `tests/plan-admission-criterion.test.ts` | PASS（8/8） |
| `tests/plan-write-integration.test.ts` | PASS（10/10） |
| `tests/plan.service.test.ts` | PASS（6/6） |
| `src/services/memory/retention-policy.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；plan-admission 84 行、plan-write-context 41 行、retention-policy 137 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe14.ts
cd server && node --import tsx ../tmp/rsi-probe15.ts
cd server && node node_modules/vitest/vitest.mjs run tests/plan-admission.test.ts tests/plan-admission-criterion.test.ts tests/plan-write-integration.test.ts tests/plan.service.test.ts --reporter=dot
cd server && node node_modules/vitest/vitest.mjs run src/services/memory/retention-policy.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- `buildPlanWriteContext` 的 SQL 在真实 SQLite 上的执行计划未验证（probe 用 fake db 断言查询分支）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/plan/plan-admission.ts`（活跃条目状态校验）
- 修改：`server/src/services/plan/plan-write-context.ts`（改为按状态查活跃条目）
- 修改：`server/src/services/plan/plan.service.ts`（新增 `listActiveBySession`）
- 修改：`server/src/repositories/plan.repository.ts`（新增 `listActiveBySession` SQL）
- 修改：`server/src/services/memory/retention-policy.ts`（`includes` → `Set`）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND9-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe14.ts`、`tmp/rsi-probe15.ts`（可删除）

采纳边界：`server/src/services/plan/`、`server/src/services/memory/`、`server/src/repositories/` 均不在 D1 自动采纳面，合并时需人工 promote。