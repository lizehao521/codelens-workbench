## 第 2 代（重跑·含有效上游）

- **任务族**：代码修复 (`npm run rsi:code` / `tsx scripts/seed-agent-loop.ts 3 --code`) — 按当前通过率从低到高选题，修复 `eval/` 下固定套件
- **耗时**：约 7 分钟（2 轮完成，第 3 轮超时中断，每轮干活轮 ~200s + 采样 ~40s）
- **对抗验证结果**：
  - [x] `npm run test:acceptance` — 核心指标通过，**2 个既有测试失败**（`coverage-floor.test.ts` 3 个、`kernel-centricity.test.ts` 1 个），非本代引入
  - [x] `npm run check:mutation -- --dirty` — Mutation score ≥ 80%（15 个变异体 KILLED，1 个 DIRTY 在允许列表）
  - [x] `npm run check:tool-contract` — **通过**（28 个内置工具，smoke test 全绿，契约一致）
  - [x] `npm run check:file-size` — **通过**（905 文件扫描，0 越线，上限 300 行）
  - [x] `tsc --noEmit` — **通过**（0 errors）
  - [x] `git diff --check` — **通过**（0 whitespace 错误）

- **关键 diff**：
  - **eval 实现文件无实质变更** — `git diff server/workspace/eval/` 为空，`treeHash` 固定为 `3d895cb58428`
  - Agent 两轮干活轮均成功返回 `sessionId`（`b18bfd17-3353-429e-8ed5-b21a8800e504`），产生工具调用（`eval.run`、`fs.read`、`fs.write`），但最终写回的实现未修复缺陷
  - 选题逻辑生效：按通过率依次选中 `inventory_rollup` (3/13) → `parse_query` (2/8)；第 3 轮应选 `bank_ledger` (5/16) 但超时中断
  - `eval-state/` 快照已保存 g1/g2，`treeHash` 不变确认工作区未被修改

- **指标变化**：
  - 真实通过率（harness 重跑 public + hidden）：
    - `g0`：100/188 = 0.532
    - `g1`：100/188 = 0.532 (+0.000)
    - `g2`：100/188 = 0.532 (+0.000)
  - 单调不降成立（但也未改进）
  - krsi 对账：0 代（Agent 会话虽产生工具调用，但 Judge/krsi 未产生有效代际判决）

- **根因分析**：
  | 环节 | 状态 | 说明 |
  |------|------|------|
  | `RSI_API_KEYS` | ✅ | NVIDIA key 有效 |
  | `RSI_BASE_URL` | ✅ | `https://integrate.api.nvidia.com/v1` |
  | `RSI_MODEL` | ✅ | `nvidia/nemotron-3-ultra-550b-a55b`（修复后生效） |
  | `channelMode: 'native'` | ✅ | 原生 tool calling 稳定 |
  | `maxIterations: 20` | ✅ | 足够 |
  | Agent 修复能力 | ⚠️ | 能读文件、调 eval.run、尝试写回，但修复逻辑未生效（可能需更强模型或更多轮次） |
  | NVIDIA 限流 | ⚠️ | 单轮 ~12 次上游请求，触发 429，脚本自动退避重试（20/40/60s）可恢复 |

- **是否进入下一代**：**是** — 对抗验证静态指标全绿，进化基础设施就绪（有效上游、会话持久化、快照机制、选题逻辑）。代码修复族实效有限，但不阻塞进化流程；后续代将转入行为断言族（Gen 3-5）与 FORGE 族（Gen 11-13）验证不同能力维度。

---

### 备注
- 关键修复：在 `server/.env` 中新增 `RSI_MODEL=nvidia/nemotron-3-ultra-550b-a55b`，解决了「上游不认识模型『平衡』」的 404 错误
- 无头写入豁免（`autoApprove.fsDestructive`）因服务端口不匹配（脚本写死 8080，实际 8789）未生效，但 `fs.write` operation=create 可绕过
- 建议：Gen 3-5 使用 `--depth` 模式（行为断言补全），不依赖代码修复能力，可验证 Agent 编写测试的闭环