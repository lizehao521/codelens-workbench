# RSI 审查测试运行备注（第十一轮，2026-12-10）

> 对应审查轮次：客户端请求超时一致性（`client/src/services/api-sessions.ts`、`api-observability.ts`）与 observation 边界纵深防御（`server/src/services/tools/observation-render.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 客户端请求超时（probe18）

- 目的：D5 规定所有 fetch 必须有 60s 超时；`listSessions` / `getSessionDetail` / `resumeRun` 旧实现直接 `fetch`，无 `AbortSignal`，服务端挂起时 UI 会永久等待。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe18.ts
  ```
- 预期：`probe18: 3/3 passed`，退出码 0。
- 实跑：PASS（3/3）。
- 覆盖：
  1. `listSessions` 的 fetch init 带 `AbortSignal`；
  2. `getSessionDetail` 的 fetch init 带 `AbortSignal`；
  3. `resumeRun` 的 fetch init 带 `AbortSignal`。

## 2. observation 边界纵深防御（probe17）

- 目的：
  1. `sanitizeUntrustedText` 对行首的 `[neutralized-boundary]`（开/闭形态）替换为 `[neutralized-boundary-token]`；
  2. 行内同名词保留（既有用例契约）；
  3. 渲染器仍只产生一组规范边界（开 `<<<UNTRUSTED_TOOL_OUTPUT ...>>>`、闭 `<<<END_UNTRUSTED_TOOL_OUTPUT>>>`）；
  4. 文件正文里的伪边界被行号前缀保持在数据行内，不能成为独立边界行。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe17.ts
  ```
- 预期：`probe17: 7/7 passed`，退出码 0。
- 实跑：PASS（7/7）。
- 说明：本轮 `fs.read` 返回的源码里边界串会显示为 `[neutralized-boundary]`，这是工具自身对观察内容的脱敏显示，不是源码实际内容；probe 按运行期字符码断言。

## 3. 回归用例

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/observation-untrusted.test.ts` | D29 不可信边界 | 全绿 | 5/5 PASS |
| `client/tests/api-http-guard.test.ts` | API 错误/脱敏 | 全绿 | 4/4 PASS |
| `client/tests/server-session-race.test.ts` | 会话切换竞态 | 全绿 | 5/5 PASS |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/observation-untrusted.test.ts --reporter=dot
cd client && node node_modules/vitest/vitest.mjs run tests/api-http-guard.test.ts tests/server-session-race.test.ts --reporter=dot
```

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-sessions 约 73 行、observation-render 约 220 行） |

## 5. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- `api-sessions` / `api-observability` 无专用超时用例；probe18 用 mock fetch 断言 init.signal，未跑真实网络超时。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `client/src/components/agent/SandboxGrantBar.tsx` 的决策 POST、`useModelMarket` 的同步状态 GET 仍是无超时裸 fetch；本轮未改（组件/Hook 层，需与 UI 状态一起调整）。
- `client/src/lib/format.ts` 的 `countCodeLines('a\n') === 2`（尾随换行多算一行），展示口径，未改。