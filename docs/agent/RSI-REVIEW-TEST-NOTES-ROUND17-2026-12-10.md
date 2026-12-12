# RSI 审查测试运行备注（第十七轮，2026-12-10）

> 对应审查轮次：摘要锚点边界与工具往返配对
> （`server/src/services/agent/context-manager.service.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 摘要锚点不得落在工具组中间（probe25）

- 目的：
  1. `compact` 以 `live.length - TAIL_TURNS * 4` 选摘要边界；该边界可能落在 assistant 的多条 tool 结果中间；
  2. 旧实现把 `head` 切到边界、`tail` 从 tool 结果开头，摘要锚点也插在 tool 结果前；
  3. 本轮 `buildView` 立即把锚点后的 tool 结果重放给上游 → “有 tool 结果、无 tool_calls” 400；
  4. 下次 `buildView` 从锚点之后重放同样以 tool 开头，400 持续；
  5. 修复：边界向前回退到该组 assistant，锚点 seq 同步取回退后的行，整组留在 tail；已存在的坏锚点在读取时丢弃前导孤儿 tool 行。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe25.ts
  ```
- 预期：`probe25: 6/6 passed`，退出码 0。
- 实跑：
  - 修复后 PASS（6/6）；
  - 临时回退只保留旧边界逻辑（不改其他代码）→ **4/6**，失败项：
    `first view keeps pairing`、
    `anchor is immediately followed by the tool-call assistant`；
  - 已恢复修复并复跑 6/6。
- 覆盖：
  1. 触发压缩（`compacted === true`）；
  2. 首次视图配对有效；
  3. 锚点确实插入；
  4. 锚点后第一条是可带 tool_calls 的 assistant；
  5. 第二次 `buildView` 从锚点重放仍配对有效；
  6. 第二次视图没有前导孤儿 tool 结果。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tests/context-manager.test.ts` | PASS（12/12） |
| `tests/token-estimator.test.ts` | PASS（13/13） |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；context-manager 300 行） |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/context-manager.test.ts tests/token-estimator.test.ts tests/agent-loop-e2e.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实上游对“摘要 + 前导 tool 结果”返回 400 的端到端复现未跑；probe25 在 ContextManager 纯内存 fake 上验证配对与锚点位置。
- 旧存量坏锚点的真实数据库迁移未构造；读取侧丢弃逻辑由 `second view` 用例覆盖。

## 4. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `TAIL_TURNS * 4` 仍是启发式；回退到 assistant 可能让 tail 超过 6 轮（只增不减，无配对风险）。