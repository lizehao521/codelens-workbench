# RSI 审查日志 · 第三十三轮

- 日期：2026-12-10
- 范围：`server/src/services/agent/abort-registry.ts`、`server/src/services/agent/agent-loop.service.ts`
- 方式：`code.review` 上游本轮仍 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 一次性对抗探针」
- 结论：修复 P2 两项（同一根因的两个症状），P3 记录 5 条

## P2：AbortRegistry 超时后新 run 继承已中止控制器 + 旧 run 收尾误删新 run entry

### 症状

`abortAndWait` 的契约是：同会话新请求到来时先中止旧 run，最多等 35s；超时后调用方继续处理新请求（旧 run 会在下一个终止检查点自行退出）。

旧实现有三处与该契约冲突：

1. `register(sessionId)` 无条件复用现有控制器。超时后旧控制器已是 `signal.aborted === true`，新 run 拿到的 signal 一开始就是中止态，第一次终止检查即命中，用户看到“刚发起就被中止”。
2. `release(sessionId)` 按 sessionId 盲删 entry。超时后旧 run 最终收尾时，会把新 run 的 entry 删掉；新 run 从此失去 `/abort` 通道，`isActive` 判定也失真。
3. `markDone(sessionId)` 同样按 sessionId 结算。旧 run 的收尾可能提前 `notifyDone` 新 run 的 entry，使后续 `abortAndWait` 误以为新 run 已退出。

三者叠加会破坏“同会话串行”不变式（P0-2），并造成新 run 被秒取消或无法中止。

### 修复

- `register`：只在旧控制器**未中止**时复用；已中止则新建并替换 entry。
- `release` / `markDone`：增加可选 `controller` 参数，按控制器身份校验；旧 run 不得操作新 run 的 entry。
- `AgentLoopService`：把 `registryController` 从 `prepareSession` 的返回值带到 `run`，再带进 `finalizeRun`；release 收敛为 `finalizeRun` **唯一一处**，并携带本次 run 的 controller。
- 删除三处早期 `markDone`/`release`（空响应收尾、流中断收尾、`finish` 内）：这些路径随后都会经过 `run` 的 `finally`，由 `finalizeRun` 统一交还槽位。

### 关键代码

`abort-registry.ts`：

```ts
register(sessionId: string): AbortController {
  const existing = this.entries.get(sessionId);
  // 已中止的旧控制器不能复用：abortAndWait 超时后调用方按契约继续处理新请求，
  // 若这里把旧的 aborted controller 交回去，新 run 的 signal 一开始就是中止态，
  // 会在第一次检查时被秒取消（用户看到“刚发起就中止”）。
  if (existing && !existing.controller.signal.aborted) return existing.controller;
  const controller = new AbortController();
  let notifyDone!: () => void;
  const done = new Promise<void>((resolve) => { notifyDone = resolve; });
  this.entries.set(sessionId, { controller, done, notifyDone });
  return controller;
}

markDone(sessionId: string, controller?: AbortController): void {
  const entry = this.entries.get(sessionId);
  // 超时后新 run 已经换了控制器：旧 run 的收尾不得把新 run 标记为完成。
  if (!entry || (controller && entry.controller !== controller)) return;
  entry.notifyDone();
}

release(sessionId: string, controller?: AbortController): void {
  const entry = this.entries.get(sessionId);
  if (!entry) return;
  // 同上：旧 run 的 release 不能删掉新 run 的 entry（否则新 run 失去 abort 通道）。
  if (controller && entry.controller !== controller) return;
  entry.notifyDone(); // a release also means the run is over
  this.entries.delete(sessionId);
}
```

`agent-loop.service.ts`：

```ts
// prepareSession 返回类型新增 controller
controller: AbortController;

// run() 解构并传入 finalizeRun
const { ..., controller } = prep;
this.finalizeRun({ runCancel: cancel, controller, session, traceId, traceStatus, isFallback, clientIp, usage });

// finalizeRun 唯一 release 点
this.deps.abortRegistry.release(p.session.id, p.controller);
```

## P3：记录未改项

| 位置 | 说明 |
|---|---|
| `AbortRegistry.isActive` | 只看 entry 是否存在；超时后、新 run 注册前存在“有 entry 但已中止”的短窗口，`isActive` 仍为 true。可改为 `entry && !entry.controller.signal.aborted` |
| `abortAndWait` | 超时后旧 run 仍在跑、新 run 已启动，两者会并行到旧 run 的下一个终止检查；这是“有界等待”的固有取舍，不是新回归 |
| `release(sessionId)` | 保留无 controller 的旧签名以兼容既有测试；未来新调用方漏传 controller 仍可能删掉新 entry。建议把参数改为必填并同步测试 |
| `markDone` | 生产路径已不再调用（`finalizeRun` 的 `release` 会 `notifyDone`），只剩测试使用；可降级为测试辅助或删除 |
| `ABORT_WAIT_TIMEOUT_MS` | 35s 硬编码，与“最长工具超时 30s”手工对齐；建议由工具超时配置推导 |

## 验证证据

### 一次性探针 probe34

- 文件：`tmp/rsi-probe34.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe34.ts`
- 断言：
  1. 存活状态同会话复用同一控制器；
  2. `abortAndWait` 超时返回 true 且旧 signal 已中止；
  3. 超时后新 run 拿到**新的、未中止的**控制器；
  4. 旧 run 的 `release`/`markDone` 不得删除或结算新 entry；
  5. 新 run 自己的 `release` 才清掉 entry。
- 结果：`probe34: 9/9 passed`，exit 0。
- 修复前第 3–5 项失败（新 run 复用 aborted 控制器、旧 release 删新 entry）。

### 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/agent-loop-e2e.test.ts` | 10/10 PASS（含 P0-2 同会话串行守卫、abortAndWait 有界） |
| `server/tests/self-upgrade/agent-loop-split.test.ts` | 10/10 PASS |
| `server/tests/cancel-signal.test.ts` | 12/12 PASS |
| `server/tests/run-cancel-reason.test.ts` | 4/4 PASS |
| `client/tests/server-session-race.test.ts` | 5/5 PASS |

### 静态闸门

- server `tsc --noEmit`：exit 0，0 error。
- `check:file-size`：943/943 达标、0 越线（存量豁免 91 件）；`abort-registry` 101 行；`agent-loop` 1533 行属豁免存量。
- 闸门仍提示 `server/src/utils/ssrf-guard.ts` 可移出豁免（人所有，本轮未改）。

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实“旧 run 卡住 >35s、新请求进入、旧 run 随后正常收尾”的端到端时序未构造；probe34 直接覆盖注册表语义。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。
- `code.review` 上游本轮仍 HTTP 503（CodeArts 凭据过期）。

## 变更文件

- `server/src/services/agent/abort-registry.ts`
- `server/src/services/agent/agent-loop.service.ts`
- `docs/agent/RSI-REVIEW-TEST-NOTES-ROUND27-2026-12-10.md`
- `tmp/rsi-probe34.ts`（一次性，可删）

未改动任何 `tests/`、`scripts/`、`self-upgrade/` 文件；未伪造账本记录。