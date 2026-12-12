# RSI 第十三轮审查交付日志

> 日期：2026-12-10
> 范围：SSE 写路径（`server/src/utils/sse.ts`）与参数摘要（`server/src/utils/digest.ts`）。
> 对抗模式：`code.review` 上游仍为 HTTP 503（CodeArts 临时凭据过期），本轮采用「静态闸门 + 分层深读 + 可执行探针」的自递归对抗；probe11 6/6、probe12 5/5 全部通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（审批摘要碰撞，已修）

### digest 的 `__proto__` 参数被摘要吞掉 → `Object.create(null)`

- 位置：`server/src/utils/digest.ts` 的 `canonicalizeArgs`
- 发现：
  - `JSON.parse('{"__proto__":{"polluted":true}}')` 会产生 own 的 `__proto__` 键；
  - 旧实现用 `const out = {}` 接收，并执行 `out[key] = ...`，键为 `__proto__` 时触发原型 setter，不创建 own property；
  - `JSON.stringify(out)` 因此得到 `{}`，与「空参数」摘要完全相同。
- 影响：
  - `argsDigest` 同时服务于审批 token 绑定与循环检测；
  - 用户审批的是「无参数」调用，实际执行时工具（尤其是允许任意 `additionalProperties` 的 MCP 工具）收到 `__proto__` 载荷，token 仍然匹配；
  - 循环检测也会把两次不同调用当成同一次，可能提前触发重复拦截或漏拦。
- 处置：
  ```ts
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, item] of entries) out[key] = canonicalizeArgs(item, false);
  return out;
  ```
  null 原型对象上赋值不会走原型 setter，`__proto__` 成为普通 own 键并进入 JSON。
- 验证：`tmp/rsi-probe12.ts` 5/5 —— `{"__proto__":...}` 与 `{}` 摘要不同；摘要过程不污染全局 `Object.prototype`；普通参数键序无关；`timeoutMs` 仍被剔除。
- 回归：`tests/digest.test.ts` 5/5、`tests/approval-service.test.ts` 9/9、`tests/approval-secret.test.ts` 5/5 全绿。

---

## P2（SSE 异常扩散，已修）

### sendSSEEvent 的序列化/断连异常会抛回 Runner

- 位置：`server/src/utils/sse.ts` 的 `sendSSEEvent`、`startSSEHeartbeat`
- 发现：
  1. `JSON.stringify(data)` 对 BigInt、循环引用会 throw；`sendSSEEvent` 没有 try/catch，异常沿 emit 调用链抛回 Agent Runner，可能中断整个 run；
  2. 只判 `res.writableEnded`，不判 `res.destroyed`；socket 已断但未 end 时仍写帧；
  3. `res.write` 在连接异常时可能 throw，无兜底；
  4. 心跳定时器同样只判 `writableEnded`，断连后每个周期都可能抛一次。
- 处置：
  - 序列化失败降级为 `data: null` 帧（保留事件名，客户端可继续推进）；
  - `writableEnded || destroyed` 双短路；
  - 两次 `res.write` 包 try/catch；
  - 心跳加 `destroyed` 判断，写失败时 `clearInterval(timer)` 停表。
- 验证：`tmp/rsi-probe11.ts` 6/6 —— destroyed 不写帧、循环引用/BigInt 不抛且降级 null、正常对象照常序列化、write 抛错被吞。
- 回归：`tests/sse-backpressure.test.ts` 3/3 PASS（SseWriter 的背压语义不受影响）。

---

## P3（记录，未改）

1. **`VOLATILE_KEYS` 在所有深度剔除**
   - 位置：`digest.ts`
   - `timeoutMs`/`maxBytes`/`maxEntries`/`contextLines` 不论出现在哪一层都被排除在摘要外。若某工具把同名字段当语义参数，审批摘要不会绑定其变化。当前视为「执行旋钮」的有意设计；建议在审批文档中明示，或改成「仅顶层剔除」。

2. **`setSSEHeaders` 未 `flushHeaders()`**
   - 位置：`sse.ts`
   - 首帧前可能被代理缓冲；若各 SSE 路由已自行 flush 则无影响。需逐路由确认后再统一。

3. **`RECOVERY_CODE_INVALID` 映射 404**
   - 位置：`errors.ts`
   - 语义更像 400/422；涉及 API 契约与客户端错误映射，单独调整。

4. **`startSSEHeartbeat` 依赖调用方 stop**
   - 写失败会自行停表，但正常关闭时仍依赖返回值；若调用方遗漏，timer 会空转到进程退出。可加 `res.once('close', stop)` 兜底。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe11.ts`（SSE 坏数据/断连） | PASS（6/6） |
| `tmp/rsi-probe12.ts`（摘要 `__proto__`） | PASS（5/5） |
| `tests/sse-backpressure.test.ts` | PASS（3/3） |
| `tests/digest.test.ts` | PASS（5/5） |
| `tests/approval-service.test.ts` | PASS（9/9） |
| `tests/approval-secret.test.ts` | PASS（5/5） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；sse/digest 均远低于 300 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe11.ts
cd server && node --import tsx ../tmp/rsi-probe12.ts
cd server && node node_modules/vitest/vitest.mjs run tests/sse-backpressure.test.ts tests/digest.test.ts tests/approval-service.test.ts tests/approval-secret.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- `sendSSEEvent` 在真实 socket 半关闭时的时序（Node `write` 行为）未做端到端验证，仅以 fake res 覆盖。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 临时凭据过期）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/utils/digest.ts`（`canonicalizeArgs` 使用 null 原型）
- 修改：`server/src/utils/sse.ts`（序列化兜底、destroyed 判定、写异常兜底、心跳停表）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND7-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe11.ts`、`tmp/rsi-probe12.ts`（可删除）

采纳边界：`server/src/utils/` 属 D1 自动采纳面，可按 D1 流程提交。