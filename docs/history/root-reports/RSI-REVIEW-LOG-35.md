# RSI 自我递归对抗审查 · 第三十五轮

日期：2026-12-10
审查面：`ToolExecutor.latestPendingByCallId` 的“最新 pending”语义
对抗方式：`code.review` 本轮恢复可用（HTTP 200），另用「静态闸门 + 可执行探针」复核
改动文件：`server/src/services/tools/executor.service.ts`

---

## 一、P2：`latestPendingByCallId` 取最旧 pending，而不是最新

### 现象

`ToolCallRepository.listBySession` 的 SQL 是：

```sql
SELECT * FROM tool_calls WHERE session_id = ? ORDER BY created_at ASC
```

旧实现直接 `.find()`：

```ts
private latestPendingByCallId(sessionId: string, callId: string): ToolCallRow | undefined {
  return this.deps.toolCalls.listBySession(sessionId).find((row) => row.call_id === callId && row.status === 'pending');
}
```

`find()` 从 ASC 列表头部开始扫，命中第一条 pending 就返回 —— 拿到的是**最旧**的 pending 行，与方法名和调用处注释的“latest”相反。

### 触发面

同一 `callId` 出现多条 pending：

- 上游模型重复生成同一个 `tool_call_id`；
- 用户改参数重提期间，旧行尚未收尾、新行已 pending；
- 并发/补偿路径同时登记。

此时 `revised_direct` 后执行器应取新行，却执行旧行参数，或对已被替代的行汇报结果；对文件类工具是“按旧参数写一次”的实际副作用。

### 修复

```ts
  private latestPendingByCallId(sessionId: string, callId: string): ToolCallRow | undefined {
    return this.deps.toolCalls.listBySession(sessionId).filter((row) => row.call_id === callId && row.status === 'pending').at(-1); // ASC list: newest pending wins
  }
```

首版写成倒序 `for`（+8 行），`check:file-size` 报：

```
FAIL server/src/services/tools/executor.service.ts 762 行 —— 比棘轮上限 754 多了 8 行
```

改为 `filter().at(-1)` 后回到 **754 行**（恰在上限），闸门恢复 `943/943 达标 / 0 越线`。

---

## 二、P3（记录，未改）

| 位置 | 发现 | 说明 |
|---|---|---|
| `server/src/services/memory/tool-call.repository.ts:113` | `getByCallId` 用 `ORDER BY created_at DESC LIMIT 1`，`created_at` 为毫秒，同毫秒写入无第二排序键，返回哪条不稳定 | 可加 `rowid DESC` 兜底；仓储不在本轮改动面，未擅动 |
| `tool-call.repository.ts:118` | `listBySession` 同为 `created_at ASC`，同毫秒并列时 `.at(-1)` 的“最新”依赖 SQLite 返回顺序 | 与上一条同因 |
| `executor.service.ts:472` | `.filter().at(-1)` 每次分配一个数组；调用频率低，换取可读性 | 可改 `findLast` 省拷贝（Node 18+） |
| `server/src/services/agent/agent-loop.service.ts` | `code.review` 报 `parseRegexFallback` 圈复杂度 18、`prepareSession` 12 超阈值 | 可读性债，非行为缺陷；拆分需配用例 |
| `server/src/services/tools/effect-preview.ts` | `buildWriteDiff` 圈复杂度 20、`buildEffectPreview` 亦超阈值 | 同上 |
| `server/src/services/tools/sensitive-path.ts` | `code.review` 把 `~/.ssh`、`.aws`、`.password-store` 等敏感路径清单本身报成“硬编码敏感路径字面量”，共 33 条阻塞级 | **误报**：这是检测清单，不是凭证；报告存档备查，不修 |
| `server/.env` | `DEEP_ASSESSOR_BASE_URL` 与源码默认值不一致 | 环境漂移，未改 |
| `scripts/file-size-baseline.json` | `ssrf-guard.ts` 已 ≤300 行仍在豁免清单，闸门提示可移出 | 需 `attribution=human` + 重锚，未改 |

---

## 三、验证证据

### 1. 一次性对抗探针 `tmp/rsi-probe36.ts`

运行：

```bash
cd server && node --import tsx ../tmp/rsi-probe36.ts
```

构造：假 `toolCalls.listBySession` 返回按 `created_at ASC` 排列的行；直接调用执行器私有方法 `latestPendingByCallId`（运行时 private 仅为 TS 修饰）。

断言与实跑：

```
ok two pending -> newest row
ok newest non-pending -> fall back to older pending
ok no pending -> undefined
probe36: 3/3 passed
```

退出码 0。证据边界：旧实现按 ASC `.find()` 必然返回第一条（row_1），本轮未回退源码复跑旧分数，probe36 为新增行为断言。

### 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/executor.service.test.ts` | 9/9 PASS |
| `server/tests/approval-service.test.ts` | 9/9 PASS |
| `server/tests/agent-loop-e2e.test.ts` | 10/10 PASS |

运行方式：`test.run`，`root=server`，超时 120s。

### 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线；`executor.service.ts` 754 行。
- `code.review`：`server/src/services/tools` 42 条、`server/src/services/agent` 24 条；逐条核对后均为圈复杂度或敏感清单误报，未发现新的逻辑/安全缺陷。报告：
  - `e91b53cf-421a-41ba-9f3b-a0b0ceecabef`（tools，42 条）
  - `f2804047-3727-431a-b855-82f8e03544bf`（agent，24 条）
  - `.artifacts/ff579f78-1eb5-4cc3-8529-c69618063f3e.json`
  - `.artifacts/78e3bee3-021e-4a51-b524-dd3e739708b7.json`

### 4. 未执行（UNEXEC，不折算为通过）

- 全量 `npm run test:acceptance`。
- client 全量 57 文件。
- `scripts/e2e.sh`。
- 真实“同一 `callId` 并发出现两条 pending”的端到端时序；probe36 只覆盖方法语义。
- 同毫秒 `created_at` 并列的排序用例。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。

---

## 四、结论

- 修复：执行器不再取最旧 pending，改为按 ASC 列表取末尾；同名 `callId` 重提/重复时按最新行执行。
- 证据：probe36 3/3；executor 9/9、approval-service 9/9、agent-loop-e2e 10/10；server typecheck 0 error；行数闸 943/943；`code.review` 66 条均为复杂度/敏感清单误报。
- 未改任何 `tests/` 文件；`tmp/rsi-probe36.ts`、`tmp/list-issues*.mjs` 为一次性工具，可删除。
- 全量验收与 E2E 仍为 UNEXEC，不能视为通过。