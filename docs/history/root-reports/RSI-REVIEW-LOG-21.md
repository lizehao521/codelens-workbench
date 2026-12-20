# RSI 第二十一轮审查交付日志

> 日期：2026-12-10
> 范围：react 通道 token 预算与通道能力契约
> （`server/src/services/agent/agent-loop.service.ts`、`channel-router.service.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe23 6/6 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（react 分支忽略预算适配后的 maxTokens，已修）

- 位置：`agent-loop.service.ts` 的 `runTurn`，react 分支 `runReactTurn({ ... maxTokens: req.maxTokens ... })`
- 发现：
  - `maxTokens` 初始为 `req.maxTokens`；
  - 当上游返回截断、`adaptOutputBudget(maxTokens)` 给出更小值时，`runTurn` 返回 `{ kind: 'retry', maxTokens: next }`，外层把局部变量 `maxTokens` 更新；
  - native 分支传的是更新后的 `maxTokens`；
  - react 分支旧代码传 `req.maxTokens`，**忽略预算收紧**；
  - 结果：react 通道在截断重试后仍按原始输出上限请求，可能再次超预算，预算适配形同只在 native 生效。
- 处置：
  - react 分支改为传 `maxTokens`，与 native 分支同源；
  - 加注释说明“预算收紧必须两个通道都生效”。
- 验证口径与边界：
  - `agent-loop-e2e.test.ts` 10/10、`output-budget.test.ts` 5/5、`react-parser.test.ts` 13/13 PASS；
  - 这是调用点一行修复，没有纯函数入口可直接驱动“第二次 react 请求的 max_tokens 下降”；完整链路需 HTTP 流 + 截断重试，标 **UNEXEC**，未折算为通过；
  - 静态证据：修改前 `maxTokens: req.maxTokens` 在 react 分支唯一命中，修改后为 `maxTokens`。

---

## P3（channel-router 显式 react 仍声明 nativeTools=true，已修）

- 位置：`channel-router.service.ts` 的 `decide('react', ...)`
- 发现：
  - qwen/deepseek 等静态能力表默认 `nativeTools: true`；
  - 旧实现显式 react 时把 `capabilities` 原样返回，形成「react 通道 + 原生工具可用」的自相矛盾契约；
  - `auto` 降级分支明确写了“不能让 react 通道 + nativeTools=true 并存”，两边口径分叉；
  - 当前 `runReactTurn` 不向 adapter 传 tools，所以尚未造成原生工具泄漏；风险在后续复用 `decision.capabilities` 的调用方。
- 处置：显式 react 返回 `{ ...capabilities, nativeTools: false }`。
- 验证：probe23 6/6（显式 react false、静态 qwen true、显式 native true、auto 降级 false）。

---

## P3（记录，未改）

1. **`ChannelRouter.getModelProbeStatus` 是 TODO 死方法**
   - 恒返回 `null`；`ProviderModelRepository.getProbeStatus` 已在第十轮修好却无人调用；
   - 构造依赖 `providerModelRepo` 实际闲置；
   - 需确认“模型同步只改 registry 还是也读 DB”的边界后接线。

2. **显式 native 忽略 `deprecated`**
   - `decide('native')` 只把 `unsupported` 记为提示，`degraded=false`；EOL 模型仍宣告原生可用。
   - 显式用户意图能否覆盖 EOL 需产品确认。

3. **`failed` 探测不缓存**
   - 注释明确“网络抖动不得永久降级”，但持续故障时每轮都重新探测，上游成本高。
   - 可加短期失败退避，不改长期缓存语义。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe23.ts`（显式 react / native / auto 降级契约） | PASS（6/6） |
| `tests/agent-loop-e2e.test.ts` | PASS（10/10） |
| `tests/output-budget.test.ts` | PASS（5/5） |
| `tests/react-parser.test.ts` | PASS（13/13） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；channel-router 约 295 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe23.ts
cd server && node node_modules/vitest/vitest.mjs run tests/agent-loop-e2e.test.ts tests/output-budget.test.ts tests/react-parser.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

修复前反证：

- probe23：`explicit react does not claim native tools` 失败（qwen 静态 `nativeTools=true` 被原样返回）。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- react 通道“预算截断后第二次请求 max_tokens 下降”的端到端探针未构造。
- `ChannelRouter.getModelProbeStatus` 未接线，未验证 DB EOL 状态对路由的影响。

---

## 遗留项（沿用，状态不变）

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）；建议在 `registerAll` 检测同 server canonical 重复。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。

---

## 变更文件

- 修改：`server/src/services/agent/agent-loop.service.ts`
  - react 分支 `maxTokens: req.maxTokens` → `maxTokens`
- 修改：`server/src/services/agent/channel-router.service.ts`
  - 显式 react 返回 `nativeTools: false`
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND15-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe23.ts`（可删除）

采纳边界：`src/services/agent/` 不在 D1 自动采纳面，合并时需人工 promote。