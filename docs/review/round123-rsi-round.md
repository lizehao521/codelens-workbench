# 轮 123 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 20/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读/不直追加；本轮节记录落于此文件，供主日志合并 / 引用。

## ① 自主 RSI 择优声明

**选中的单**：`R123-C1` —— **恢复行数棘轮闸红**（`file-size-ratchet` 闸）

**来源**：既有红诊断（非 backlog 条目；`.self-upgrade/backlog.json` 在写白名单外，本轮未直读改写）。

**择优理由**（影响面 × 风险 × 依赖）：
- **影响面最大**：这是**上一轮（R122-C1）自己引入的新红**——`mcp-manager.service.ts` 从 357 行增至 362 行，撞破棘轮上限 358 → 闸红。按 §0「上一轮未验收绿不开下一轮」，上一轮记录的「本轮引入新红=0」是**错读数**，本轮必须先恢复。
- **风险最高**：行数棘轮闸是**门禁级**闸（`test:acceptance` 串了 `npm run check:file-size`），红着会让整个验收门禁失败，且「棘轮上限被涨」会让闸形同装饰。
- **依赖为零**：无前置阻塞；修法 = 零行为变化的等价搬运（把「解析 + scrub 合并」收进 `mcp-path-discipline.ts`，管理器只剩一次调用）。
- 其余 8 条既有红（版本 SSOT / 评审独立性 tag 依赖 / playbook 指纹 / 缺陷台账）均为环境类，按基线豁免登记，不立新单。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R123-C1 | 增强（等价搬运 · 恢复红闸） | 既有红诊断（R122-C1 引入） | 新增 `resolveSpawnEntry` 于 `server/src/services/mcp/mcp-path-discipline.ts`；接线改为调用它于 `mcp-manager.service.ts`；新增 `server/tests/mcp-spawn-entry.test.ts` | 7 条判据（等价 / env 顺序 / scrub 生效 / 非路径 env 不误改 / 换 cwd 不漂移 / cwd 恒为绝对 / 接线点唯一）+ 棘轮闸转绿（355 ≤ 358） | 判据=7 条单测 + 破坏夹具；闸门=行数棘轮闸 + 等价性断言；账本=本记录 + 对账表（`CAPABILITY-LEDGER.md` 白名单外，由记录方合并） | `git revert` 本轮 commit 即回滚（单文件新增 + 一处接线） | **验收绿** |

**分类判定**：不新增外部可观察行为（无新端点 / 工具 / 页面 / 判据面），只把既有接线的机械样板收进模块 → **增强**（补既有路径的缺口 · 等价搬运），非新功能。

## ③ 逐单红→绿读数

**R123-C1 · 增强 · 来源既有红（R122-C1 引入）**

① **判据/红**：新建 `server/tests/mcp-spawn-entry.test.ts`（7 条）。读数：`vitest run --root server tests/mcp-spawn-entry.test.ts` → **exit 1，1 failed / 6 passed**（失败项 =「管理器里仍是接线：接线点存在且只有一处」—— 管理器尚未接到 `resolveSpawnEntry`）。

② **实现到绿**：
- `mcp-path-discipline.ts` 新增 `resolveSpawnEntry(config, scrubEnv, parentEnv?, baseCwd?)`：内部调 `resolveServerEntryPaths` 后再叠一层 `scrubEnv(parentEnv)`（**配置值在上、进程环境在下**，与 R122 接线的 `{ ...scrubEnv(process.env), ...entry.env }` 逐键等价）。
- `mcp-manager.service.ts` 接线改为一次 `resolveSpawnEntry(config, scrubEnv)`；并把注释压紧、`McpToolCacheEntry.annotations` 压成一行、去掉尾随空白行（**纯格式精炼，零行为变化**）。
- 行数读数：**357（R122 前）→ 362（R122 接线后）→ 355（本轮）**，回到上限 358 以内。

③ **自用验用**（内部增强 → 基线对照 + 调用方回归 + 真实配置探针）：
- 调用方回归 `mcp-spawn-entry` / `mcp-path-discipline` / `mcp-connector` / `mcp-command` / `mcp-heartbeat-config`：**64 passed / 0 failed，exit 0**（改前 = 改后）。
- 自用探针 `_r123_dogfood.mjs`（用**真实** `server/config/mcp-servers.json`，baseCwd = `server/`）：`[codelens-knowledge] args 1/1 绝对 | cwd=...\server`，解析后 `...\server\mcp-servers\codelens-knowledge-mcp.cjs` **EXISTS** → **1 pass / 0 fail**。
- 破坏夹具 `_r123_mutation_probe.mjs`：**M1 KILLED**（env 顺序反转）/ **M2 KILLED**（cwd 不传 baseCwd）/ **M3 SURVIVED**（`cwd: resolved.cwd ?? baseCwd` → `cwd: resolved.cwd`）→ **2/3 KILLED**。

**等价变异体说明（§18.1 铁律）**：M3 **无法被任何行为断言打红** —— `resolveServerEntryPaths` 返回的 `cwd` 恒为字符串（`entry.cwd ? path.resolve(...) : baseCwd`），`?? baseCwd` 是冗余兜底，两实现行为等价 → 属**等价变异体**而非判据洞；已在夹具文件头与测试注释显式记录，并保留「cwd 恒为绝对路径」这条对外语义断言钉住该不变量本身。

④ **对账/账本/提交**：状态 = **验收绿**；提交见 ⑥；账本 = 本记录 + 对账表。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 7 条单测全绿（纯函数同证据同判决）；typecheck exit 0；棘轮闸 exit 0（0 越线）；破坏夹具 2/3 KILLED（M3 记为等价变异体，有据） |
| **L1** 结构化/过程层 | **pass** | 四步齐全：判据/红 → 实现到绿 → 自用验用 → 对账；红→绿读数有机器可读产出（vitest exit 码 + 探针输出） |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；按 §18.2 **UNEXEC ≠ PASS**，不计入覆盖率分子，也不替 L0/L1 签字 |
| **L3** 对抗层 | **unexec** | 无独立红队接线（`assessor_not_wired`）；本轮以**破坏夹具**作为 L0 层对抗性证据，不冒充 L3 判决 |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；L2/L3 不可用，**不进分母**。available 层 2/2 均 pass → 覆盖率 2/2 = 1.0；无 fail → **RunVerdict = pass**（非 inconclusive）。
**基线豁免**：既有红 8 条与本轮无关；本轮**引入新红 = 0**。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `node server/node_modules/typescript/bin/tsc --noEmit -p server/tsconfig.json` | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run --root server tests/mcp-spawn-entry.test.ts` | **7 passed / 0 failed，exit 0** |
| 调用方回归 | `vitest run --root server tests/mcp-{spawn-entry,path-discipline,connector,command,heartbeat-config}.test.ts` | **64 passed / 0 failed，exit 0** |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1758 文件 / 0 越线**（本轮前：1 越线） |
| 全量（server） | `vitest run --root server --reporter=json` | 4632 tests：**4622 passed / 8 failed / 2 pending**；616 suites / 5 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 9 failed → 现在 8 failed；`file-size-ratchet.test.ts` 那条闸红**已转绿**）。

**既有红名单（基线豁免 · 8 条 / 5 文件 · 环境类）**：
- `version-ssot-check.test.ts`（3）——版本 SSOT 生成链与仓库状态漂移
- `scripts/check-review-independence.test.ts`（2）——依赖本地 git tag `v2.78.1^..v2.78.1` diff
- `scripts/check-review-independence-crlf.test.ts`（1）——同上（R5 依赖）
- `agent/playbook-injection.test.ts`（1）——手册指纹 `2a43750aecb2` vs 实际 `1453dbb16606`
- `scripts/check-defects.test.ts`（1）——缺陷台账负债条数口径（92 条 / 44 条）

**不在本轮范围**，不立新单。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round123-rsi-round.md`（本文件） |
| 新增源码 | `server/src/services/mcp/mcp-path-discipline.ts`（新增 `resolveSpawnEntry`） |
| 接线改动 | `server/src/services/mcp/mcp-manager.service.ts`（一次调用 + 格式精炼） |
| 新增测试 | `server/tests/mcp-spawn-entry.test.ts`（7 条） |
| 破坏夹具 | `docs/review/_r123_mutation_probe.mjs`（2/3 KILLED，M3 等价变异体有据） |
| 自用探针 | `docs/review/_r123_dogfood.mjs`（真实配置 PASS） |
| 辅助探针 | `docs/review/_r123_{sum,fails,lines,blank,tail,eol,howmuch,trim,trim2,ratchet,ratchet_scan,wire_lines}.mjs` |
| 全量原始读数 | `server/docs/review/_r123_full_vitest.json`（基线）、`server/docs/review/_r123_full_after.json`（改后） |
| 主日志合并节 | 见下方「合并节（供主日志追加）」，由记录方合并进 `RSI-REVIEW-LOG-NEW.md` |
| 提交 | `f7310e1`（6 文件精确路径，无既有脏文件被携带） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| R123-C1（行数棘轮闸红恢复） | **本轮验收绿** |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外，未直读/直改 → 由记录方/有权限侧落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：无 open 可择优项（backlog 在写白名单外不可读）；既有红 8 条为环境类。H1–H5 硬门槛本轮未全绿（H4 零红测试不成立）→ 按 §14.1 **不具备进入软收敛判定资格**，需先处理既有红。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 | 1（R123-C1，恢复行数棘轮闸红） |
| 变更单数 | 1（增强 · 等价搬运） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（1 failed / 6 passed）→ 7 passed / exit 0 |
| 破坏夹具 | ✅ 2/3 KILLED（M3 记为等价变异体，有据） |
| 行数棘轮 | ✅ 362 → 355（上限 358），闸 exit 0 |
| typecheck | ✅ exit 0 |
| 本轮新红 | **0** |
| 既有红 | 8 条 / 5 文件（基线豁免，环境类） |
| 写范围合规 | ✅ 仅 `server/src/`、`server/tests/`、`docs/review/` |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。
- backlog 条目状态未直改（`.self-upgrade/` 在写白名单外）。

token 账：由宿主提供（Agent 不可见，按 §15.2 不估算、不编造）。

---

## 合并节（供主日志追加）

```
## 轮 123 · 行数棘轮闸红恢复 · 增强（等价搬运）

- 来源：既有红诊断（R122-C1 引入的新红）
- 变更单：R123-C1 增强 —— resolveSpawnEntry 收进 mcp-path-discipline.ts，管理器接线改为一次调用；
  mcp-manager.service.ts 357 → 362（R122）→ 355（本轮），回到棘轮上限 358 内
- 判据：新增 tests/mcp-spawn-entry.test.ts（7 条）
- 红→绿：exit 1（1 failed/6 passed）→ 7 passed / exit 0
- 破坏夹具：2/3 KILLED（M3 等价变异体，有据）
- 自用探针：真实 config/mcp-servers.json → EXISTS（1 pass / 0 fail）
- 棘轮闸：exit 0，1758 文件 / 0 越线
- 全量回归：4622 passed / 8 failed / 2 pending（本轮新红 0；既有红 8 条环境类）
- 判据塔：L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass
```
