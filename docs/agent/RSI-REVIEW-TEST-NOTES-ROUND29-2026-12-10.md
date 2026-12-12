# RSI 审查 · 第三十五轮测试运行备注（2026-12-10）

范围：`ToolExecutor.latestPendingByCallId` 的“最新 pending”语义。
修复文件：`server/src/services/tools/executor.service.ts`。

## 1. 一次性对抗探针 probe36

- 文件：`tmp/rsi-probe36.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe36.ts`
- 构造：假 `toolCalls.listBySession` 返回按 `created_at ASC` 排列的行；直接调用执行器的私有方法
  `latestPendingByCallId`（运行时 private 仅为 TS 修饰）。
- 断言：
  1. 同一 `callId` 有两条 pending（row_1 旧、row_2 新）时，必须返回 **row_2**；
  2. 最新行不是 pending（running）时，回退到更早的 pending row_3；
  3. 没有 pending 时返回 `undefined`。
- 预期：3/3 通过，exit 0。
- 实跑：
  ```
  ok two pending -> newest row
  ok newest non-pending -> fall back to older pending
  ok no pending -> undefined
  probe36: 3/3 passed
  ```
- 证据边界：旧实现 `listBySession(ASC).find(...)` 必然返回 row_1；本轮未回退源码复跑旧分数，
  probe36 为新增行为断言。

## 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/executor.service.test.ts` | 9/9 PASS |
| `server/tests/approval-service.test.ts` | 9/9 PASS |
| `server/tests/agent-loop-e2e.test.ts` | 10/10 PASS |

运行方式：`test.run`，`root=server`，超时 120s。

## 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线；`executor.service.ts` 754 行，恰在存量上限。
- `code.review` 本轮恢复：`server/src/services/tools` 42 条、`server/src/services/agent` 24 条，均为圈复杂度 + 敏感路径字面量白名单误报，未发现新的逻辑/安全缺陷；报告见 `.artifacts/ff579f78-1eb5-4cc3-8529-c69618063f3e.json` 与 `.artifacts/78e3bee3-021e-4a51-b524-dd3e739708b7.json`。

## 4. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实“同一 `callId` 并发出现两条 pending”的端到端时序未构造；probe36 直接覆盖方法语义。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。
- `created_at` 同毫秒时 SQLite 排序无第二排序键（`rowid`），`.at(-1)` 的“最新”在极端同毫秒并列时依赖数据库返回顺序；未构造同毫秒用例，记录为 P3。