# 轮 87 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 5/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

工作区剩余已跟踪脏文件全是**轮 87 之前就存在的**（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round8[1-6]-rsi-round.md`），**本轮提交未携带其中任何一个**（R83-C5 所述问题维持原状，交权限侧）。

---

## 收口正文 · 轮 87（自主 RSI 处理上一轮遗留 · 20 轮任务第 5/20 轮）

### ① 自主 RSI 择优声明

**选中的单：R83-C4** —— README「## 环境变量」表缺 `MODEL_SOURCE_API_KEY`（`assert-env-docs` 闸红）。

**择优理由（影响面 × 风险 × 依赖）**：它是当前 backlog 里**唯一的「闸已修好却一直红着」项**——`scripts/assert-env-docs.mjs` 是「README 表 = env.ts schema」的一一对应闸（90 键），闸红导致接线判据 `assert-env-docs.test.ts` 长期红，等于「env.ts 新增键、README 少写一行」在 CI 上**没有闸**。零前置、零权限侧阻塞、零契约变更、可独立红→绿。

**未选单如实上报**：R83-C1（本轮把事实面查清——范围锁已在 `write-intent.ts` + `fs-write.tool.ts` 两处落地，gateWriteCall 内那段是**第三处重复实现且零传参**——但「接线 vs 删字段」仍是设计取舍，**连续第 4 轮未选，建议人决策**）· R82-C3 / R83-C5 / R87-C3（需权限侧）· R83-C2（核查类排最后）· R84-C1（ADR-023 契约变更需人决策）· R85-C2（测试基建债）。

### ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R87-C1** | 修复 | 空转#（闸红 · README 表缺键） | `README.md:91`（表内插 1 行） | 新判据 4 例红→绿 + 接线判据 6 例转绿 + 全量引入红 0 | `d72f19a` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/env-docs-model-source-key.test.ts`；闸门=`scripts/assert-env-docs.mjs` 本体 + typecheck + 行数棘轮 + 全量对账；账本=本轮记录 + 对账表。
**另立单（未顺手修）**：**R87-C2** README:160「（83 键）」与实测 90 键不符 · **R87-C3** 执行面 `node <相对路径>` 被 managed loader 拦、`cwd:""` 被拒（与 §16.3 不符）。

### ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| `node scripts/assert-env-docs.mjs` | **exit 1** · `缺失: MODEL_SOURCE_API_KEY` · 90 vs 89 | ✓ **exit 0** · 90 vs 90 · `OK:` |
| 新判据（4 例） | **4 failed / 4** | ✓ **4 passed / 4** |
| 既有接线判据（6 例） | **1 failed / 6** | ✓ **6 passed / 6** |
| typecheck | 基线 0 | ✓ 0 |
| 行数棘轮 | 基线 PASS | ✓ 1431 文件 / 0 越线 |
| 文档引用闸 | 基线 PASS | ✓ 9/9 |
| 全量 vitest | 4460 / **10** failed / 4448 / 2 pending | **4464 / 9 failed / 4453 / 2 pending** |
| **本轮引入红** | — | **0**（`_r87_diff.mjs`：新增 0、修复 1） |

**打回 0 次**；**判据自修 1 次**（首版 `repoRoot` 三级回退落到仓库外 → 探测实测 depth=2 正确；修正后红因归位为「缺行」，非夹具 bug）。

### ④ 判据塔验收（§18）

L0 = **pass**（新判据 4 + 接线 6 + 靶区 55 + 全量 4464 + 闸实跑 exit 0）；L1/L2/L3 = **unexec**（修复类 `not_declared`）。分母只算 `available===true` → **1/1 = 100% → RunVerdict = pass**（UNEXEC ≠ PASS）。
自用验用：走闸**本体**，正向 exit 0 + 反向证「闸不是永真」+ 内容断言（默认值=空、说明含回退）→ **PASS**，痕迹 `docs/review/round87-dogfood.txt`。

### ⑤ 全量回归结果

typecheck ✓ 0 · 行数棘轮 ✓ 0 越线 · 文档引用 ✓ 9/9 · 全量 **4464 / 9 failed / 4453 passed / 2 pending** · **本轮引入红 = 0** · 修复既有红 1 条（10 → 9）。既有红名单 9 条与轮 86 基线**逐条同名同序**。
提交纪律：两次 `git diff --cached --name-only` 恰好 **9 / 1** 文件，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/` 等脏文件（轮 81 教训未重演）。提交 `16b9e1a`（代码+判据+证据）、`b086927`（记录）。

### ⑥ 交付物路径

`docs/review/round87-rsi-round.md`（记录）· `round87-before-vitest.json` / `round87-after-vitest.json` / `round87-dogfood.txt` · 脚本 `_r87_sum.mjs` `_r87_diff.mjs` `server/scripts/_r87_dogfood.mjs` `_r87_cleanup.mjs` · 新判据 `server/tests/env-docs-model-source-key.test.ts` · 生产改动 `README.md`。**主日志追加节：内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**。

### ⑦ 剩余 backlog

**R83-C1**（连续 4 轮未选，事实面已查清，建议人决策）· **R82-C3**（需权限侧；本轮补事实：`server/scripts/lib/agent-feedback.ts:24` 已指向该文件，缺的是生产写闸拒绝的落账通道）· **R83-C2** · **R83-C5**（本轮用精确路径提交规避携带）· **R84-C1** · **R85-C2** · **R87-C2**（新立）· **R87-C3**（新立，权限侧）· ~~**R83-C4**~~（本轮闭合 → 移出）。

### ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（修复类） | PASS |
| H3 | 缺陷池载体 | 8 条（无新增） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 10→9 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新增 4 例 + 接线转绿 | PASS |

写范围仅 `README.md` / `server/tests/` / `server/scripts/` / `docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，未用 `node -e` 承载逻辑，args 无元字符（一次含引号的探针被闸拒，未执行）。

token 账：本轮 prompt=6236765 / completion=17983（来源：session_r87.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。