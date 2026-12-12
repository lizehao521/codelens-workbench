# RSI 审查测试运行备注（第二轮，2026-12-10）

> 对应审查轮次：客户端状态层 + 服务端 provider/validator 层的对抗复核。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 本轮改动对应的验证

### 1.1 `customBaseUrl` 元数据规范化（server）

- 目的：证明 `169.254.169.254`、`metadata.google.internal.`、IPv4-mapped `[::ffff:169.254.169.254]`、`[fd00:ec2::254]` 都被拒；公网 `https://api.example.com/v1` 与 mapped 公网 `[::ffff:8.8.8.8]` 不被误杀。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe2.ts
  ```
- 预期：`probe2: 10/10 passed`，退出码 0。
- 实跑：PASS（10/10）。
- 配套用例：
  ```bash
  cd server && node node_modules/vitest/vitest.mjs run tests/agent-custom-baseurl.test.ts --reporter=dot
  ```
  实跑 12/12 PASS。

### 1.2 工具卡结果渲染（client store）

- 目的：`content: [null, {type:'text',text:'ok'}]` 不得抛 `TypeError`；失败后再成功必须清掉旧 `error`。
- 运行方式：与 1.1 同一个探针（同进程加载 client store）。
- 预期：`content null does not throw`、`success clears stale error` 等 4 条断言通过。
- 实跑：PASS。
- 配套用例：
  ```bash
  cd client && node node_modules/vitest/vitest.mjs run tests/tool-call-hydration.test.ts --reporter=dot
  ```
  实跑 10/10 PASS；`tests/approval-store.test.ts` 11/11 PASS；`tests/server-session-race.test.ts` 5/5 PASS。

### 1.3 出网 LLM 限速等待后重新取号（server）

- 目的：等待窗口滑出后，本次请求必须重新 `acquireOnce` 写入时间戳，避免限速漂移成 `LIMIT+1/窗口`。
- 运行方式：
  ```bash
  cd server && node node_modules/vitest/vitest.mjs run tests/llm-rate-limit.test.ts tests/rate-limit.test.ts --reporter=dot
  ```
- 预期：纯函数 `computeRateWait` 5/5、HTTP 限速 6/6 全绿；`acquireRateLimit` 的循环分支依赖真实 60s 窗口，本轮未构造慢测（UNEXEC），仅由类型检查与代码走查覆盖。
- 实跑：5/5 PASS、6/6 PASS。

## 2. 闸门

| 检查 | 结果 |
| --- | --- |
| `server tsc --noEmit` | PASS（0 error） |
| `client tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线） |

## 3. UNEXEC 与已知限制

- `client` 的 `.tsx` 组件用例无法在本运行态直接跑：`tool-call-card-clip-suffix.test.tsx` / `tool-call-diff.test.tsx` 报 `act is not a function`（React 19 运行态与测试导入不匹配），属环境问题；本次改动为 store/validator 纯 TS 逻辑，已用 1.2 探针与 `.ts` 用例覆盖。
- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`：UNEXEC。
- 上一轮遗留项（`file-size-baseline` 的 `ssrf-guard` 条目、`.env` 漂移、http-request errno 表、approval-secret Windows ACL）本轮未处理，状态不变。

## 4. 一次性文件

`tmp/rsi-probe2.ts` 为可执行探针，任务结束可删除；`tmp/rsi-probe.ts`（上一轮）同理。