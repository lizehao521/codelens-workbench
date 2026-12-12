# RSI 第二十三轮审查交付日志

> 日期：2026-12-10
> 范围：摘要锚点边界与工具往返配对（`server/src/services/agent/context-manager.service.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe25 6/6 通过，回退旧边界逻辑复现 4/6。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（摘要锚点落进工具组中间，已修）

- 位置：`context-manager.service.ts` 的 `compact`
- 发现：
  - 边界用 `keepFrom = live.length - TAIL_TURNS * 4` 按消息条数估算；
  - 当该位置落在 assistant 的**多条 tool 结果中间**时：
    - `head = live.slice(0, keepFrom)` 只带走 assistant 与部分结果；
    - `tail = rowsToUpstreamMessages(live.slice(keepFrom))` 以 tool 结果开头；
    - 摘要锚点的 `boundarySeq` 也取该 tool 行，锚点插在 tool 结果之前；
  - 首次 `buildView` 立即把“有 tool 结果、无 tool_calls”的结构重放给上游 → 400；
  - 下一次 `buildView` 从锚点之后重放，仍以 tool 开头 → 400 持续，且无法自愈。
- 处置：
  ```ts
  let keepFromAligned = Math.max(0, live.length - TAIL_TURNS * 4);
  while (keepFromAligned > 0 && live[keepFromAligned]?.role === 'tool') keepFromAligned -= 1;
  ```
  - 边界向前回退到该组 assistant，整组留在 tail；
  - `head` / `tail` / `boundarySeq` 全部改用 `keepFromAligned`，避免“内容回退了、锚点没回退”的二次错位。
- 验证：probe25 修复后 6/6；临时回退旧边界逻辑 4/6，失败项 `first view keeps pairing`、`anchor is immediately followed by the tool-call assistant`。

---

## P2（存量坏锚点无读取侧防线，已修）

- 位置：`context-manager.service.ts` 的 `buildView`
- 发现：
  - 旧版本已落盘的摘要锚点可能位于工具组中间；
  - 只修新压缩路径无法修复历史会话，任何后续 `buildView` 仍会以孤儿 tool 结果开头并 400。
- 处置：
  ```ts
  let live = anchorIdx >= 0 ? rows.slice(anchorIdx + 1) : rows;
  while (live.length > 0 && live[0]!.role === 'tool') live = live.slice(1);
  ```
  - 锚点已声明覆盖这些行，丢弃前导孤儿 tool 结果比把错误结构重放给上游安全；
  - probe25 第二次 `buildView` 验证配对有效且无前导孤儿。
- 边界：这是读取侧防护，不修改历史行本身；静默丢弃无事件/日志（见 P3）。

---

## P2（修复后行数越线，已修）

- `context-manager.service.ts` 从 293 行涨到 **304 行**；
- `check:file-size` 实测：
  ```
  [FAIL] server/src/services/agent/context-manager.service.ts 304 行 —— 新文件 304 行 > 300，且不在棘轮清单里
  ```
- 处置：合并变量、压缩注释（保留“为什么”而非重复“做什么”），回到 **300 行**；
- 复跑：`943/943 达标 / 0 越线`。

---

## P3（记录，未改）

1. **`TAIL_TURNS * 4` 仍是启发式**
   - 一条用户消息 + 其 assistant/tool fallout 并非恒为 4 条；
   - 回退到 assistant 会让 tail 略超 6 轮，但方向是“多保留”，不破坏配对。

2. **读取侧丢弃前导 tool 行是静默的**
   - 历史坏锚点被修复但不可观测；
   - 可接 SSE 诊断事件或计数，需确认噪声预算。

3. **锚点 seq 回退可能覆盖更多行**
   - 回退后 head 少一行、summary 覆盖范围略小；
   - 属保守方向，不影响正确性。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe25.ts`（锚点边界 + 重放） | PASS（6/6） |
| 同探针回退旧边界逻辑 | FAIL（4/6，反证成立） |
| `tests/context-manager.test.ts` | PASS（12/12） |
| `tests/token-estimator.test.ts` | PASS（13/13） |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；context-manager 300 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe25.ts
cd server && node node_modules/vitest/vitest.mjs run tests/context-manager.test.ts tests/token-estimator.test.ts tests/agent-loop-e2e.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe25 覆盖：

1. 触发压缩（`compacted === true`）；
2. 首次视图配对有效；
3. 锚点确实插入；
4. 锚点后第一条是可带 tool_calls 的 assistant；
5. 第二次 `buildView` 从锚点重放仍配对有效；
6. 第二次视图没有前导孤儿 tool 结果。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实上游对“摘要 + 前导 tool 结果”返回 400 的端到端复现未跑；probe25 在 ContextManager 纯内存 fake 上验证配对与锚点位置。
- 旧存量坏锚点的真实数据库迁移未构造；读取侧丢弃逻辑由 `second view` 用例覆盖。

---

## 遗留项（沿用，状态不变）

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。

---

## 变更文件

- 修改：`server/src/services/agent/context-manager.service.ts`
  - `compact`：边界回退到工具组 assistant，`head`/`tail`/`boundarySeq` 统一使用 `keepFromAligned`
  - `buildView`：读取侧丢弃前导孤儿 tool 行，兼容存量坏锚点
  - 行数从 304 压缩回 300，恢复棘轮
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND17-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe25.ts`（可删除）

采纳边界：`src/services/agent/` 不在 D1 自动采纳面，合并时需人工 promote。