# RSI 审查测试运行备注（第十五轮，2026-12-10）

> 对应审查轮次：react 通道的 token 预算与通道能力契约
> （`server/src/services/agent/agent-loop.service.ts`、`channel-router.service.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 显式 react 不得声明 nativeTools=true（probe23）

- 目的：
  1. `ChannelRouter.decide('react', ...)` 返回 `channel='react'`，但旧实现把静态 `capabilities` 原样返回；
  2. 对 qwen/deepseek 等静态 `nativeTools=true` 的 provider，形成「react 通道 + 原生工具可用」的自相矛盾契约，与 auto 降级分支（显式置 false）不一致；
  3. 显式 native 仍应保留 `nativeTools=true`；auto 命中缓存 `unsupported` 时仍降级 react 且 false。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe23.ts
  ```
- 预期：`probe23: 6/6 passed`，退出码 0。
- 实跑：PASS（6/6）。
- 覆盖：
  1. 显式 react 的 channel 为 `react`；
  2. 显式 react 的 `nativeTools === false`；
  3. 静态 qwen 默认确实是 `nativeTools === true`（证明修复有意义）；
  4. 显式 native 仍为 `true`；
  5. auto 命中缓存 `unsupported` 时 channel=react 且 degraded=true；
  6. auto 降级结果 `nativeTools === false`。

> 说明：当前 `runReactTurn` 不向 adapter 传 tools，因此该矛盾在现有调用链上尚未造成原生工具泄漏；修复的是通道契约不变式，防止后续复用 `decision.capabilities` 时踩坑。

## 2. react 通道必须使用预算适配后的 maxTokens

- 位置：`agent-loop.service.ts` 的 `runTurn`
- 现状：
  - 本地变量 `maxTokens` 初始为 `req.maxTokens`，在 `kind === 'retry'` 时被 `turnResult.maxTokens` 更新；
  - native 分支传的是 `maxTokens`；
  - react 分支旧代码传 `req.maxTokens`，**忽略预算适配结果**；
  - 结果：上下文预算收紧/截断重试后，react 通道仍按原始上限请求，可能再次超预算。
- 处置：react 分支改为传 `maxTokens`，与 native 分支统一。
- 验证口径：
  - `agent-loop-e2e.test.ts` 10/10、`output-budget.test.ts` 5/5、`react-parser.test.ts` 13/13 PASS；
  - 本修复是调用点一行，**没有**专用运行时探针能直接证明“第二次 react 请求的 max_tokens 下降”（完整链路需要驱动 HTTP 流 + 截断重试），标 UNEXEC；
  - 代码走查证据：修改前 `grep 'maxTokens: req.maxTokens'` 命中唯一一处 react 分支，修改后为 `maxTokens`。

## 3. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| `tests/output-budget.test.ts` | PASS（5/5） |
| `tests/react-parser.test.ts` | PASS（13/13） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；channel-router 约 295 行，agent-loop 1537 行属存量豁免） |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/agent-loop-e2e.test.ts tests/output-budget.test.ts tests/react-parser.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- react 通道“预算截断后第二次请求 max_tokens 下降”的端到端探针未构造。
- `ChannelRouter.getModelProbeStatus` 仍是 TODO 死方法，未接 `ProviderModelRepository.getProbeStatus`；本轮未改。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。