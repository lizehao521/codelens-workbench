# 轮 87 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 5/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。
> 协议：`docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v5.5.md`（§0–§18）。开工基线 HEAD = `d72f19a`。

---

## ① 自主 RSI 择优声明

**选中的单：R83-C4** —— README「## 环境变量」表缺 `MODEL_SOURCE_API_KEY`（闸红）。

**择优理由（影响面 × 风险 × 依赖）**：

| 维度 | 读数 |
|---|---|
| **影响面** | 该缺口挂在 `scripts/assert-env-docs.mjs` 这条**一一对应闸**上：schema 90 键 vs 表 90 行。它不只是「文档少一行」——闸红导致 `server/tests/scripts/assert-env-docs.test.ts` 长期红，等于「env.ts 新增键、README 少写一行」这件事在 CI 上**没有闸**（既有判据 R9-C2 的接线判据正是钉这个的）。 |
| **风险** | **红闸门持续失效**是当前 backlog 里唯一的「闸已修好但一直红着」项。轮 86 记录已确认它是既有红（非轮 82 引入），但**既有红不等于可以不管**——闸红着，闸就不再是闸。 |
| **依赖** | 零前置、零权限侧阻塞、零契约变更、可独立红→绿。 |

**同类比较（为什么不是其他单）**：

| 候选单 | 为什么不选 |
|---|---|
| **R83-C1**（gateWriteCall 的 relPath/allowedPrefixes 无生产调用方） | backlog 明写「需先定『闸门层是否该有第二道范围锁』设计取舍」。本轮诊断进一步确认：范围锁已由 `services/tools/write-intent.ts`（执行器级前置）+ `fs-write.tool.ts:114/265`（jail 后权威判定）实现，`gateWriteCall` 里那段是**第三处重复实现**且零调用方传参。**接线还是删字段是设计取舍，不是执行问题** → 连续第 4 轮未选，仍建议人决策（见 ⑦）。 |
| **R82-C3**（scope 越界落 `.self-upgrade/rejections.jsonl`） | `.self-upgrade/` 在禁写范围，需权限侧配合 → 阻塞。**本轮新发现**：`server/scripts/lib/agent-feedback.ts:24` 已指向该文件（RSI 路径在用），说明文件本身存在（实测 63KB），缺的是**生产写闸拒绝时的落账通道**，与单面描述略有出入，已在 ⑦ 注明。 |
| **R83-C2**（`server/scratch/debris-runtime.ts.orig:397` 残渣引用） | 非生产代码（scratch 目录），纯核查类，按择优原则排最后。 |
| **R83-C5**（工作区非白名单脏文件） | 需权限侧决定提交或丢弃 → 阻塞。本轮已按铁律用**精确路径提交**规避携带（见 ⑥）。 |
| **R84-C1**（ToolErrorKind 是否加 scope_violation 第 11 值） | 扩 LOCKED 枚举是 ADR-023 契约变更，需人决策 → 阻塞。 |
| **R85-C2**（测试桩缺驼峰/下划线映射） | 测试基建债，影响面小于「红闸门恢复」；轮 86 已注明其覆盖范围扩大，仍留在队列。 |

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R87-C1** | **修复** | 空转#（闸红 · README 表缺键） | `README.md:91`（表内插行） | 新判据 `server/tests/env-docs-model-source-key.test.ts` **4 例红 → 4 例绿**；接线判据 `assert-env-docs.test.ts` 6 例转绿；全量引入红 = 0 | `d72f19a` + `codelens-run/backups/`（README 备份） | **验收绿** |

**闸三问**：判据 = `server/tests/env-docs-model-source-key.test.ts`（4 例，含「闸退出码 0」正向与「闸不是永真」反向）；闸门 = `scripts/assert-env-docs.mjs`（本体）+ typecheck + 行数棘轮 + 全量对账；账本 = 本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 未改写，同步登记于此）。

**一张单只做一件事**：本单只补 README 表缺行。**发现的新问题另立单**（未顺手修，见 ⑦）：
- **R87-C2（新立）**：README:160 口径说明写「（83 键）」，与闸实测 90 键不符 —— 同一次缺口造成的漂移，属**文档读数漂移**，与本单的「缺行」是两件事，另立单排队。
- **R87-C3（新立）**：执行面异常 —— 本轮 exec 观测到两处与协议 §16.3 不符：① `node <相对路径>` 形式在本轮多数调用被 managed loader 拦截（`--version` 等选项正常），需从仓库根以 `node <path>` 跑通；② `cwd: ""`（协议列为白名单首项）被拒 `cwd not allowed: ""`。**属权限侧执行面**，不在本轮写范围，登记待权限侧确认。

---

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| `node scripts/assert-env-docs.mjs` | **exit 1** · `README 环境变量表缺失: MODEL_SOURCE_API_KEY` · `schema=90 / 表=89 / 独立=1` | ✓ **exit 0** · `schema=90 / 表=90 / 独立=1` · `OK: README env 表与 env.ts schema…` |
| `tests/env-docs-model-source-key.test.ts`（新判据） | **4 failed / 4**（全部因缺行） | ✓ **4 passed / 4** |
| `tests/scripts/assert-env-docs.test.ts`（既有接线判据） | **1 failed / 6**（仓库实跑闸 exit 1） | ✓ **6 passed / 6** |
| `tsc --noEmit`（server 项目） | 基线 0 | ✓ 退出码 0 |
| `scripts/check-file-size.mjs`（行数棘轮） | 基线 PASS | ✓ **1431 文件 / 0 越线** |
| `scripts/check-doc-refs.mjs`（文档引用） | 基线 PASS | ✓ **9/9 PASS** |
| 全量 vitest | **4460 / 10 failed / 4448 passed / 2 pending** | **4464 / 9 failed / 4453 passed / 2 pending** |
| **本轮引入红** | — | **0**（`_r87_diff.mjs` 比对：新增 0 条、修复 1 条） |

**打回 0 次**；**判据自修 1 次**（首版 `repoRoot` 用三级回退落到仓库根之外，探测脚本实测 depth=2 才正确 → 改回两级后红因归位为「缺行」，见 ④ 证据链）。

**红因归位（防假红）**：首跑 4 例全红但根因是路径解析（`C:\Users\Admin\Desktop\README.md`），属**夹具 bug 不是判据**；修正后红因变为 `README 环境变量表缺失: MODEL_SOURCE_API_KEY` + `expected null not to be null` —— 这才是本单该红的红。

---

## ④ 判据塔验收（§18）

| 层 | 产出 | 三态 |
|---|---|---|
| **L0 机械判据** | 新判据 4 例 + 接线判据 6 例 + 靶区 55 例 + 全量 4464 例 + 闸脚本实跑 exit 0 | **pass** |
| L1 | N/A（修复类，`not_declared`） | unexec |
| L2 | N/A（修复类，`not_declared`） | unexec |
| L3 | N/A（修复类，`not_declared`） | unexec |

分母只算 `available === true`：**1/1 = 100%** → **RunVerdict = pass**（UNEXEC ≠ PASS）。
证据 τ：`docs/review/round87-before-vitest.json`、`round87-after-vitest.json`、`round87-dogfood.txt`、`_r87_sum.mjs` / `_r87_diff.mjs` 读数。

**自用验用（§2 / §5.5 分级：文档·配置类）**：`node server/scripts/_r87_dogfood.mjs` 走 `scripts/assert-env-docs.mjs` **本体**（不是测试桩）→ 正向 exit 0；反向用闸同一口径复核「剔除该行后差集非空」→ 证闸不是永真；内容断言默认值列 = 「空」（与 schema `.default('')` 一致）、说明含回退关系（`OPENROUTER_API_KEY` + 「回退」）→ **PASS**。痕迹：`docs/review/round87-dogfood.txt`。

---

## ⑤ 全量回归结果

typecheck ✓ 退出码 0 · 行数棘轮 ✓ 0 越线 · 文档引用 ✓ 9/9 · 全量 **4464 / 9 failed / 4453 passed / 2 pending** · **本轮引入红 = 0** · 修复既有红 1 条（`assert-env-docs.test.ts`，10 → 9）。

**既有红名单（9 条，基线豁免）**：`agent/playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1 · `check-review-independence` ×2 · `version-ssot-check` ×3。**与轮 86 基线逐条同名同序，未增加**。

**提交纪律（轮 81 教训）**：本轮只用**精确路径** add（`git add <路径>` 逐项），未用 `git add -A` / `-p` 批量；提交前 `git diff --cached --name-only` 两次核对，**无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/` 等既有脏文件**（R83-C5 所述脏文件仍在工作区，未被本轮携带）。

---

## ⑥ 交付物路径

| 类别 | 路径 |
|---|---|
| 轮记录 | `docs/review/round87-rsi-round.md`（本文件） |
| 生产改动 | `README.md`（表内插 1 行） |
| 新判据 | `server/tests/env-docs-model-source-key.test.ts` |
| 自用验用脚本 + 痕迹 | `server/scripts/_r87_dogfood.mjs` · `docs/review/round87-dogfood.txt` |
| 对账脚本 | `docs/review/_r87_sum.mjs` · `docs/review/_r87_diff.mjs` |
| 证据 | `docs/review/round87-before-vitest.json` · `docs/review/round87-after-vitest.json` |
| 清理脚本 | `server/scripts/_r87_cleanup.mjs`（已删临时探测脚本） |

**主日志追加节：内容备好（= 本正文），未直读 / 未追加**（840KB > 500KB，按任务书由记录方备好供有权限侧合并）。

---

## ⑦ 剩余 backlog

| 编号 | 事项 | 本轮状态 |
|---|---|---|
| **R83-C1** | gateWriteCall 的 `relPath`/`allowedPrefixes` 无生产调用方传参 | **连续第 4 轮未选** —— 本轮诊断已把设计取舍的**事实面**查清（范围锁已在 `write-intent.ts` + `fs-write.tool.ts` 两处落地；gateWriteCall 内那段是第三处重复实现且零传参），但「接线 vs 删字段」仍是取舍 → **建议人决策** |
| **R82-C3** | scope 越界拒绝落 `.self-upgrade/rejections.jsonl` | 需权限侧。**本轮补充事实**：`server/scripts/lib/agent-feedback.ts:24` 已指向该文件（RSI 路径在用，实测 63KB），缺的是**生产写闸拒绝**的落账通道 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 残渣引用 | 纯核查类，排最后 |
| **R83-C5** | 工作区非白名单脏文件 | 需权限侧（本轮已用精确路径提交规避携带） |
| **R84-C1** | ToolErrorKind 加 scope_violation 第 11 值 | ADR-023 契约变更，需人决策 |
| **R85-C2** | `executor-scope-marker.test.ts` 桩缺驼峰/下划线映射 | 测试基建债（轮 86 已注明覆盖范围扩大） |
| **R87-C2（新立）** | README:160 口径说明「（83 键）」与实测 90 键不符 | 文档读数漂移，另立单（本轮未顺手改） |
| **R87-C3（新立）** | 执行面：`node <相对路径>` 被 managed loader 拦 + `cwd: ""` 被拒（与 §16.3 不符） | 权限侧，登记待确认 |
| ~~**R83-C4**~~ | ~~README 表缺 `MODEL_SOURCE_API_KEY`~~ | **本轮闭合 → 移出** |

---

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（修复类） | PASS |
| H3 | 缺陷池载体 | 8 条（无新增；R87-C2/C3 为 backlog 新单，非缺陷池） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 10 → 9（−1） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新增 4 例 + 接线判据转绿 | PASS |

写范围仅 `README.md`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（写前自动备份到 `codelens-run/backups/` 由工具侧完成）；`CAPABILITY-LEDGER.md` 未改写（同步登记在本记录 + 对账表）；exec 仅 `node` / `git`，未用 `node -e` 承载逻辑（仅一次元字符探针被闸拒，未执行），args 无元字符。

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）
