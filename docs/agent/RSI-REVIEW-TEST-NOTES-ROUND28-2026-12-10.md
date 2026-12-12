# RSI 审查 · 第三十四轮测试运行备注（2026-12-10）

范围：`ApprovalService.requestApproval` 在任务 deadline 已耗尽时，对同一 `callId` 残留 park 的收口。
修复文件：`server/src/services/agent/approval.service.ts`。

## 1. 一次性对抗探针 probe35

- 文件：`tmp/rsi-probe35.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe35.ts`
- 构造：假 `ApprovalRepository.insert` 只返回递增 id，不落盘；假 `SseWriter` 的 `emit` 为空操作。
  用同一 `sessionId + callId` 发起两次 `requestApproval`：
  1. 第一次 `deadline` 为未来 → 正常 park；
  2. 第二次 `deadline` 已过期 → 必须返回 `expired`，且**先唤醒旧 park**。
- 断言：
  1. 第二次返回 `expired`；
  2. 旧 park 在 100ms 内以 `aborted` 结算（不是等到旧定时器 5 分钟）；
  3. 过期请求不新增审批行（`insertCount === 1`）。
- 预期：4/4 通过，exit 0。
- 实跑：
  ```
  ok deadline exhausted returns expired
  ok old park is woken
  ok old park decision is aborted
  ok no extra approval row inserted for expired request
  probe35: 4/4 passed
  ```
- 证据边界：旧实现会在 `callParks.get(key)` 之前 `return 'expired'`，旧 park 只能等自身 5 分钟定时器；本轮未回退源码复跑旧分数，probe35 为新增行为断言。

## 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/approval-service.test.ts` | 9/9 PASS（含 prolong / token 校验 / 三振） |
| `server/tests/approval-dedup.test.ts` | 4/4 PASS |
| `server/tests/self-upgrade/approval-wait-budget.test.ts` | 4/4 PASS |
| `server/tests/approval-secret.test.ts` | 5/5 PASS |

运行方式：`test.run`，root=`server`，超时 120s。

## 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线（存量豁免 91 件）；`approval.service.ts` 488 行，恰在棘轮上限内。
- 闸门仍提示 `server/src/utils/ssrf-guard.ts` 可移出豁免（人所有，本轮未改）。

## 4. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实“旧 challenge 仍在等 UI、任务 deadline 到点后同一 callId 被重新请求”的 HTTP + SSE 端到端时序未构造；probe35 直接覆盖服务层 park 语义。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。
- `code.review` 上游本轮仍 HTTP 503（CodeArts 凭据过期）。