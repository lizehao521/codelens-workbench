# RSI 审查 · 第三十三轮测试运行备注（2026-12-10）

范围：`AbortRegistry` 的 aborted 控制器复用与 release 身份校验；`AgentLoopService.prepareSession` 暴露 controller、收尾统一 release。

## 1. 一次性对抗探针 probe34

- 文件：`tmp/rsi-probe34.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe34.ts`
- 目的：
  1. 同会话在存活状态下 `register` 必须复用同一控制器；
  2. `abortAndWait` 超时（旧 run 不 markDone）必须返回 true 且旧 signal 已中止；
  3. 超时后新 run 的 `register` 必须拿到**新的、未中止的**控制器；
  4. 旧 run 的 `release(sessionId, oldController)` / `markDone(sessionId, oldController)` 不得删除或结算新 entry；
  5. 新 run 自己的 `release(sessionId, newController)` 才清掉 entry。
- 预期：9/9 通过，exit 0。
- 实跑：`probe34: 9/9 passed`。

## 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/agent-loop-e2e.test.ts` | 10/10 PASS（含 P0-2 同会话串行守卫、abortAndWait 有界） |
| `server/tests/self-upgrade/agent-loop-split.test.ts` | 10/10 PASS |
| `server/tests/cancel-signal.test.ts` | 12/12 PASS |
| `server/tests/run-cancel-reason.test.ts` | 4/4 PASS |
| `client/tests/server-session-race.test.ts` | 5/5 PASS |

运行方式：`test.run`，root 分别 `server` / `client`，超时 120s。

## 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线（存量豁免 91 件）；仍提示 `server/src/utils/ssrf-guard.ts` 可移出豁免（人所有，未改）。

## 4. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实“旧 run 卡住 >35s、新请求进入、旧 run 随后正常收尾”的端到端时序未构造；probe34 用直接调用覆盖注册表语义。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。
- `code.review` 上游本轮仍 HTTP 503（CodeArts 凭据过期）。