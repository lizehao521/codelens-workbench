# RSI 审查测试运行备注（第十六轮，2026-12-10）

> 对应审查轮次：上下文瘦身的工具往返配对不变式
> （`server/src/services/agent/token-estimator.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 边界处不得拆散多结果工具组（probe24）

- 目的：
  1. `applyContextBudget` 阶段 2 从最旧开始丢「assistant tool_calls + 紧随的 tool 结果」整组；
  2. `keepTail` 边界恰好落在**多个连续 tool 结果中间**时，旧 `oldestToolExchange` 把 `end` 截到 `to`，只移除 assistant 与部分结果，尾部留下孤儿 tool 消息；
  3. 孤儿 tool 消息会让上游直接 400（有 tool 结果、无对应 tool_calls），与函数头注释的配对不变式相反；
  4. 修复后整组无法完整移除就跳过，继续找更旧的组。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe24.ts
  ```
- 预期：`probe24: 8/8 passed`，退出码 0。
- 实跑：
  - 修复后：PASS（8/8）；
  - 临时移除守卫（复现旧行为）：**6/8**，失败项为
    `multi-result group stays intact at boundary`、
    `multi-result group not partially dropped`；随后已恢复守卫并复跑 8/8。
- 覆盖：
  1. 单结果恰好落在 `keepTail` 首条：整组保留、配对有效；
  2. 单结果组不因边界被拆（旧实现本来就会 `continue`，保留为防回归）；
  3. 结果消息仍在；
  4. 完全位于 tail 之前的组：整组丢弃；
  5. 丢弃后不残留该组结果；
  6. 丢弃后配对仍有效；
  7. 多连续结果跨边界：整组保留、配对有效；
  8. 多连续结果未被部分丢弃。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tests/token-estimator.test.ts` | PASS（13/13） |
| `tests/context-manager.test.ts` | PASS（12/12） |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；token-estimator 约 210 行） |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/token-estimator.test.ts tests/context-manager.test.ts tests/agent-loop-e2e.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实上游在“孤儿 tool 消息”下返回 400 的端到端复现未跑；probe24 在纯函数层验证配对不变式。
- 并行工具调用（assistant 多个 tool_calls）与 80% 硬限同时触发的完整链路未跑。

## 4. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。