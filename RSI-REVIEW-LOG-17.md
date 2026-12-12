# RSI 第十七轮审查交付日志

> 日期：2026-12-10
> 范围：客户端请求超时一致性（`client/src/services/api-sessions.ts`、`api-observability.ts`）与 observation 不可信边界（`server/src/services/tools/observation-render.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe18 3/3、probe17 7/7 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（客户端请求缺超时，已修）

### P2-1 会话列表与详情裸 fetch，无 AbortSignal

- 位置：`client/src/services/api-sessions.ts`
- 发现：
  - `listSessions` / `getSessionDetail` 直接 `fetch(...)`，只传 headers，不传 signal；
  - `api-http.ts` 的 `get`/`send` 统一带 `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`（D5：fetch 无超时会让 UI 在挂起请求上永久等待）；
  - 这两处绕过统一封装后，服务端挂起时会话列表/详情会一直转圈，且无法区分“慢”与“死”。
- 处置：
  ```ts
  signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  ```
  两个 fetch 各加一处；`REQUEST_TIMEOUT_MS` 从 `api-http.ts` 导入。
- 验证：probe18 断言两次 fetch 的 `init.signal instanceof AbortSignal`。

### P2-2 resumeRun 无超时

- 位置：`client/src/services/api-observability.ts:75`
- 发现：
  - `resumeRun` 是 POST，直接 `fetch(..., { method: 'POST' })`；
  - 同文件的 `rollbackRun` 已带 `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`，说明是遗漏而非设计；
  - 续跑接口若在服务端同步等待，前端会无限挂起，用户无法得到 409/404 之外的超时反馈。
- 处置：
  ```ts
  const res = await fetch(`${BASE}/runs/${encodeURIComponent(runId)}/resume`, {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  ```
- 验证：probe18 第三个断言。

---

## P3（observation 边界纵深防御，已修）

### 行首 `[neutralized-boundary]` 未中和

- 位置：`observation-render.ts` 的 `sanitizeUntrustedText`
- 发现：
  - 旧实现只替换 `<<<UNTRUSTED_TOOL_OUTPUT ...>>>` 形式（含 END 形式）；
  - 中和后产生的 `[neutralized-boundary]` 若出现在**行首**，会原样保留；
  - 直接调用 `sanitizeUntrustedText` 的场景（非文件行号渲染）没有“数据行前缀”保护，行首 token 可被当作观察边界的一部分。
- 处置：
  ```ts
  return oldForm.replace(
    /^[ \t]*\[neutralized-boundary\](?=[ \t]*(?:tool=|$))/gm,
    '[neutralized-boundary-token]',
  );
  ```
  - 只处理行首 token：`tool=` 开头（开边界形态）或行尾（闭边界形态）；
  - 行内同名词保留，满足既有 `observation-untrusted` 用例契约。
- 验证：probe17 7/7 —— 行首开/闭 token 被替换；行内 token 保留；渲染器仍只产生一组规范边界；文件正文伪边界被行号前缀固定在数据行内（`3\t[neutralized-boundary]`）。
- 说明：`fs.read` 回读源码时会把边界串显示为 `[neutralized-boundary]`，这是工具自身对观察内容的脱敏显示；probe 按运行期字符码断言，避免被展示层误导。

---

## P3（记录，未改）

1. **`SandboxGrantBar.tsx` / `useModelMarket` 仍是无超时裸 fetch**
   - 授权决策 POST 与同步状态 GET；改动需要与组件 loading/error 状态一起调整，本轮未动。

2. **`redactSecrets` 只对“字段名 + 字符串值”打码**
   - `{ apiKey: { value: "sk-..." } }` 这类嵌套值不会被打码；子对象递归时字段名已不匹配。可改为字段名命中即整棵子树替换。

3. **`checkpoint.repository.ts:listOldRuns` 无调用方**
   - 全仓只有定义；且 `slice(limitRuns)` 后仍按“新→旧”返回，与“最老先淘汰”注释的直觉不一致。需先确认保留策略是否已改用 `listActiveRunsOldest`，再删或改。

4. **`countCodeLines('a\n') === 2`**
   - 尾随换行多算一行，纯展示口径，沿用前几轮记录。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe18.ts`（会话/续跑超时） | PASS（3/3） |
| `tmp/rsi-probe17.ts`（边界纵深防御） | PASS（7/7） |
| `server/tests/observation-untrusted.test.ts` | PASS（5/5） |
| `client/tests/api-http-guard.test.ts` | PASS（4/4） |
| `client/tests/server-session-race.test.ts` | PASS（5/5） |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-sessions 约 73 行、observation-render 约 220 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe18.ts
cd server && node --import tsx ../tmp/rsi-probe17.ts
cd server && node node_modules/vitest/vitest.mjs run tests/observation-untrusted.test.ts --reporter=dot
cd client && node node_modules/vitest/vitest.mjs run tests/api-http-guard.test.ts tests/server-session-race.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- `api-sessions` / `api-observability` 无专用超时用例；probe18 用 mock fetch 断言 `init.signal`，未跑真实网络超时。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`client/src/services/api-sessions.ts`（列表/详情加 AbortSignal）
- 修改：`client/src/services/api-observability.ts`（resumeRun 加 AbortSignal）
- 修改：`server/src/services/tools/observation-render.ts`（行首边界 token 中和）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND11-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe17.ts`、`tmp/rsi-probe18.ts`（可删除）

采纳边界：`client/src/services/` 属 D1（`client/src/components/`）之外的客户端服务层，`server/src/services/tools/` 亦需人工 promote；合并时请按 D1/D4 规则确认。