# 轮 90 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 8/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

Post-commit re-run: 10/10 green, readings hold. The remaining dirty files are all pre-existing (R83-C5 debris) — none carried into my commits.

---

# 收口正文 · 轮 90（自主 RSI 处理上一轮遗留 · 20 轮任务第 8/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R89-C1′** —— R89-C1 给写范围锁接上了账本通道，但**四个生产调用点一个都没传 `logPath`**，默认路径落到**禁写区** `.self-upgrade/service-audit.jsonl` → `appendServiceAudit` catch 住返回 false，**写闸不崩、账也没了**。观测面刚补上就立刻失明。

**择优理由（影响面 × 风险 × 依赖）**：
- **影响面最大**：覆盖写范围锁的 **4 处生产判定点**（`fs-write.tool.ts:115`、`:266`、`write-intent.ts:86`、`tool-forge-shared.ts:28`），即 4 个写面全受影响 —— 不修则**上一轮 R89-C1 的交付等于零**。
- **风险最高**：属于「闸在、账没了」的**静默失明**。写闸本身不报错，所以没人会发现；比没闸更危险。且它是上一轮刚引入、R89 记录 ⑦ 自己登记的已知缺口。
- **依赖最干净**：零权限侧、零契约变更、可独立红→绿。

**未选单如实上报**：R83-C5 / R87-C3 / R88-C1′（需权限侧）· R84-C1（ADR-023 LOCKED 枚举需人决策）· R85-C2（测试基建债）· R87-C2（纯文档）· R83-C2（核查类排最后）。**本轮实测复核**：R83-C2 仍命中 · R84-C1 仍 10 值 · R83-C5 脏文件仍在 · R85-C2 仍在。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R90-C1** | 增强（接线单） | 未接线# | `write-guard.ts`（增 `defaultScopeAuditLogPath()`）· `types/tool.ts`（`writeScope.auditLogPath?`）· `fs-write.tool.ts` ×2 · `write-intent.ts` · `tool-forge-shared.ts` | 新判据 4 例红→绿 + typecheck 0 + 靶区 8 文件 48 例绿 + 棘轮 0 越线 + 文档引用 9/9 + 全量引入红 0 | `ea9ddab` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/write-scope-callers-wired.test.ts`（4 例）+ R89 6 例回归；闸门=`check-file-size.mjs` + `check-doc-refs.mjs` + typecheck + 全量对账；账本=**本单本身即账本接线单**（默认落 `codelens-run/write-scope-reject.jsonl`）+ 本轮记录 + 对账表。

**判为「增强·接线单」不是「新功能」**：无新增接口/闸门/契约 —— 只是把 R89-C1 已造好的通道接进 4 个既有调用点，并把默认路径移出禁写区。**关键取舍**：接线单要的是「**不传也对**」，不是「记得传」。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（4 例） | **2 failed / 4**（①账本 0 行 · ③账本 0 行） | ✓ **4 passed / 4** |
| 靶区 8 文件 | 基线 44 绿 | ✓ **48 passed / 48** |
| typecheck / build | 基线 0 | ✓ **0 / exit 0** |
| 行数棘轮 | 1446 / 0 越线 | ✓ **1446 / 0 越线** |
| 文档引用闸 | PASS 9/9 | ✓ **9/9** |
| 全量 vitest | 4469 / 9 failed / 4458 / 2 pending | **4473 / 9 failed / 4462 / 2 pending** |
| **本轮引入红** | — | **0**（9 条既有红**逐条同名同序**） |

用例 +4，零删除。**打回 0 次**；探针自修 4 次（全在测试/探针文件，未污染生产逻辑）：误用 `.execute`（真 API 是 `.handler`）· 断言钉平台分隔符 · 探针 ④ 期望落账（实测 path-jail 先拦）· `rmSync` 先于 `process.exit` 读行数造出假 FAIL。

## ④ 判据塔验收（§18）

**L0 = pass**（新判据 4 + 靶区 48 + 全量 4473 + typecheck 0 + 棘轮 0 越线 + 文档引用 9/9 + build exit 0）；**L1/L2/L3 = unexec**（增强类 `not_declared`）。分母只算 `available===true` → **1/1 = 100% → RunVerdict = pass**（`UNEXEC ≠ PASS`）。证据 τ：`round90-after-vitest.json`。

**自用验用**：`node scripts/_r90_dogfood.mjs`（cwd=server）**exit 0** —— 走**生产构建产物** `dist/`，5 条路径真跑：越界→账本 1 行；范围内放行→不写账；未声明范围→放行不写账；上跳段→拒+不落范围锁账；默认路径不在禁写区。**账本行数 1 = PASS**。痕迹 `round90-dogfood.txt`。

## ⑤ 全量回归结果
typecheck ✓ 0 · build ✓ exit 0 · 棘轮 ✓ 0 越线 · 文档引用 ✓ 9/9 · 全量 **4473 / 9 failed / 4462 passed / 2 pending** · **本轮引入红 = 0**。既有红 9 条：`version-ssot-check` ×3 · `playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1 · `check-review-independence` ×2（与轮 89 基线逐条同名同序）。

**提交纪律**：`git diff --cached --name-only` 恰好 **11** 文件（全部本轮产物，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/`）。提交 `ea9ddab`（代码+判据+证据）、`9c9442a`（记录）。**已知既有红**：`check-service-writes.mjs` S1 报 `studio.pipeline.ts` 未登记 —— 该文件**未入版本库**（R83-C5 遗留），非本轮引入。

## ⑥ 交付物路径

`docs/review/round90-rsi-round.md` · `round90-after-vitest.json` · `round90-before-vitest.json` · `round90-dogfood.txt` · 脚本 `server/scripts/_r90_sum.mjs` `_r90_dogfood.mjs` · 新判据 `server/tests/write-scope-callers-wired.test.ts` · 生产改动 5 文件。**主日志追加节：内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R83-C2** · **R83-C5**（权限侧）· **R84-C1**（需人决策）· **R85-C2** · **R87-C2** · **R87-C3**（权限侧）· **R88-C1′**（权限侧）· ~~**R89-C1′**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力；**本单即接线单**，闭合 R89 留下的接线缺口 | PASS |
| H3 | 缺陷池载体 | 8 条（−1） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 4 例 | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（写前备份 7 次）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=5097750 / completion=19400（来源：session_r90.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。