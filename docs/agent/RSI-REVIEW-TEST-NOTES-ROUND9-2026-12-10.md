# RSI 审查测试运行备注（第九轮，2026-12-10）

> 对应审查轮次：计划写闸（plan-admission / plan-write-context）与记忆保留策略（retention-policy）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 写闸状态校验（probe14）

- 目的：`evaluatePlanAdmission` 不能只看 `activeItemId` 是否存在，必须校验该条目状态仍是 `approved`/`running`。draft/done 条目不得放行写入。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe14.ts
  ```
- 预期：`probe14: 7/7 passed`，退出码 0。
- 实跑：PASS（7/7）。
- 覆盖：
  1. running → admitted；
  2. approved → admitted；
  3. draft → no-active-item；
  4. done → no-active-item；
  5. requested 与 active 不匹配 → item-unknown；
  6. 未声明 requested → item-not-active；
  7. 非写工具 → not-a-plan-write。

## 2. 写闸上下文的 50 条截断（probe15）

- 目的：`buildPlanWriteContext` 不能只取「最近 50 条计划」再找活跃项。会话计划超过 50 条且活跃项较旧时，旧实现返回 `undefined`，写闸 fail-open。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe15.ts
  ```
- 预期：`probe15: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。
- 覆盖：
  1. 50 条最近计划均无活跃项时，仍能查到旧活跃项；
  2. 查询按 `status IN ('approved','running')` 而非分页；
  3. items 包含活跃项；
  4. items 中状态为 running；
  5. 真无活跃项时仍返回 undefined（保持历史行为）。

## 3. 回归用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/plan-admission.test.ts` | 写闸纯函数契约 | 全绿 | 12/12 PASS |
| `tests/plan-admission-criterion.test.ts` | 准入机械判据 | 全绿 | 8/8 PASS |
| `tests/plan-write-integration.test.ts` | 写闸接线 | 全绿 | 10/10 PASS |
| `tests/plan.service.test.ts` | 计划状态机/视图 | 全绿 | 6/6 PASS |
| `src/services/memory/retention-policy.test.ts` | 保留预算/冲突策略 | 全绿 | 10/10 PASS |

retention 用例位于 `src/` 下，`test.run` 只接受 `tests/`，改用：

```bash
cd server && node node_modules/vitest/vitest.mjs run src/services/memory/retention-policy.test.ts --reporter=dot
```

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；plan-admission 84 行、plan-write-context 41 行、retention-policy 137 行） |

client 本轮零改动，未重跑 client 类型检查。

## 5. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- `code.review`：HTTP 503（CodeArts 凭据过期），本轮未取得 LLM 对抗报告。
- `buildPlanWriteContext` 的 SQL 在真实 SQLite 上的执行计划未验证（probe 用 fake db 断言查询分支）。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `task-decomposer.topoOrder` 的 `nodes.includes(dep)` 为 O(V×E)，且依赖不在 nodes 时静默过滤（`decompose` 已先校验，属冗余防御）；未改。
- `task-decomposer.inInclude` 对 `path === dir`（无尾斜杠）不匹配，交付物路径正好等于目录时会被漏掉；未改。
- `evaluatePlanAdmission` 在 `toolName` 缺省时按 `fs_write` 处理，属保守默认，但调用方漏传会误判；未改。