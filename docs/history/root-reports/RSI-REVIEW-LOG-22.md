# RSI 第二十二轮审查交付日志

> 日期：2026-12-10
> 范围：上下文瘦身的工具往返配对不变式（`server/src/services/agent/token-estimator.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe24 8/8 通过，移除守卫复现旧行为 6/8。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（keepTail 边界拆散多结果工具组，已修）

- 位置：`token-estimator.ts` 的 `oldestToolExchange`
- 发现：
  - `applyContextBudget` 阶段 2 的目标是整组丢弃「assistant tool_calls + 紧随的 tool 结果」；
  - 旧实现扫描结果时循环条件是 `while (end < to && messages[end]?.role === 'tool')`，`to = messages.length - keepTail`；
  - 当 assistant 带**多个** `tool_calls`、结果连续多条，且 `keepTail` 边界恰好落在结果中间时：
    - 循环在 `end === to` 停下；
    - `end === start + 1` 检查不成立（至少有一条结果在边界前）；
    - 返回 `range = [start, to)`；
  - 调用方 `slice` 后只移除 assistant 与部分结果，**尾部留下孤儿 tool 消息**；
  - 上游收到“有 tool 结果、无对应 tool_calls”的请求会直接 400，整轮中止；
  - 函数头注释明确写着“assistant 的 tool_calls 必须和它的 tool 结果同生共死”，实现与契约相反。
- 为什么不是早就暴露：
  - 单结果组永远不会命中：若第一条结果就在 `to`，循环不进入，`end === start + 1` 直接跳过；
  - 只有“多个连续结果跨边界”这一种形态才会拆散，属于并行工具调用 + 上下文压力的组合边界。
- 处置：
  ```ts
  if (end === start + 1) continue;
  if (end === to && messages[end]?.role === 'tool') continue;
  return { start, end };
  ```
  - 组无法完整移除就跳过，继续找更旧的完整组；
  - `range === null` 时调用方 `break`，宁可少丢一条，也不破坏配对。
- 验证：
  - probe24 修复后 8/8；
  - 临时移除新增守卫复现旧行为 **6/8**，失败项：
    `multi-result group stays intact at boundary`、
    `multi-result group not partially dropped`；
  - 已恢复守卫并复跑 8/8。

---

## P3（记录，未改）

1. **`guardFrom = Math.min(2, messages.length)` 的假设**
   - 假设前两条是 system + 压缩摘要锚点；
   - 无摘要时也会多保护一条用户消息（只少丢、不越界），属保守行为。

2. **阶段 1 与阶段 2 的整组语义不一致**
   - 阶段 1 按 `tailStart` 截断工具输出，若一条 assistant 的多结果跨 `tailStart`，只会截断尾部结果，头部结果保持原样；
   - 配对不受影响，但截断不均，可后续统一为“整组按 tail 判定”。

3. **压缩失败的 `missing` 直接拼进用户可见文本**
   - 当前缺失项来自内部自检，无外部注入路径；
   - 若未来接入外部来源，需按不可信文本处理。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe24.ts`（配对不变式） | PASS（8/8） |
| 同探针移除守卫（旧行为） | FAIL（6/8，反证成立） |
| `tests/token-estimator.test.ts` | PASS（13/13） |
| `tests/context-manager.test.ts` | PASS（12/12） |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；token-estimator 约 210 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe24.ts
cd server && node node_modules/vitest/vitest.mjs run tests/token-estimator.test.ts tests/context-manager.test.ts tests/agent-loop-e2e.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe24 覆盖：

1. 单结果恰好落在 `keepTail` 首条 → 整组保留；
2. 单结果组不因边界被拆（防回归）；
3. 结果消息仍在；
4. 完全位于 tail 之前的组 → 整组丢弃；
5. 丢弃后不残留该组结果；
6. 丢弃后配对仍有效；
7. 多连续结果跨边界 → 整组保留；
8. 多连续结果未被部分丢弃。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实上游在孤儿 tool 消息下返回 400 的端到端复现未跑；probe24 在纯函数层验证配对不变式。
- 并行工具调用 + 80% 硬限同时触发的完整链路未跑。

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

- 修改：`server/src/services/agent/token-estimator.ts`
  - `oldestToolExchange` 新增“结果跨 keepTail 边界则跳过该组”的守卫
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND16-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe24.ts`（可删除）

采纳边界：`src/services/agent/` 不在 D1 自动采纳面，合并时需人工 promote。