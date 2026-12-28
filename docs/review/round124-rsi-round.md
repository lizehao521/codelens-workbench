# 轮 124 · 自主 RSI 处理上一轮遗留（backlog 择优）· 独立自主一轮第 1/1 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读/追加；本轮节记录落于此文件，供记录方合并。

---

## ① 自主 RSI 择优声明

**选中的单**：`R124-C1` —— **闸脚本的根解析必须尊重 `--root=`（R120-C2 残留面）**

**来源**：backlog 条目 `R120-C2`（「脚本用 REPO_ROOT 不读 cwd → 漏 `--root=` 误写真实 baseline（轮 120 验用踩坑）」）。

**择优理由**（影响面 × 风险 × 依赖）：

- **影响面最大**：R120-C2 的死法是「闸的尺子被改到真实仓库上，而验用者以为自己在夹具里」。
  R121-C1 只修了 `scripts/reanchor-baseline.mjs`（改成 `resolveRoot`：`--root=` > cwd > REPO_ROOT），
  但**同一死法的第二处仍在**：`scripts/check-file-size.mjs` 的 `ROOT` 来自
  `rootFromHere(import.meta.url)`，**完全忽略 `--root=`**，而它有 `--tighten` 这条会写盘的出口。
- **风险最高**：本轮**实测坐实了损伤** —— 跑红的那次 `--tighten --root=<夹具>`，
  把**真实** `scripts/file-size-baseline.json` 改写了：**33 条 ceiling 被下调**
  （`judge.service.ts` 1149→582、`checkpoint.service.ts` 1437→1298、`openai-compatible.adapter.ts` 710→635 …），
  且 `_tightenedAt` 被刷成本轮时间。已用 `git checkout -- scripts/file-size-baseline.json` 恢复，
  复核 `git diff` 为空、闸 exit 0、97 条豁免不变。**这正是 R120-C2 描述的坏法，只是换了一个脚本。**
- **依赖为零**：无前置阻塞；修法是给闸加 `--root=` 解析（根解析函数收进 `scripts/lib/gate-root.mjs`，
  与 R121-C1 的 `resolveRoot` 同口径：`--root=` > cwd（是仓库根时）> 脚本位置）。
- **判据能独立红→绿**：6 条新判据 + 3 个破坏变异体（3/3 KILLED）+ 4 条真实入口自用探针。
- 其余 backlog 条目：`R120-C3`（drift 25 条从未重锚）需人裁决、`R84-C1`（ADR-023 契约变更）需人决策、
  `R83-C5`/`R98-C2`/`R99-C2`/`R100-C2` 属授权类可写部分，影响面均小于本轮这张「闸改真实尺子」的红。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R124-C1 | 修复（闸的根解析） | backlog `R120-C2`（R121-C1 残留面） | `scripts/lib/gate-root.mjs`（新增 `resolveGateRoot`）；`scripts/check-file-size.mjs`（改用 `resolveGateRoot` + 根来源上屏 + 拒绝回落）；新增 `server/tests/gate-root-resolve.test.ts`（6 条） | 6 条判据（`--root=` 读夹具 / `--tighten` 不碰真实清单 / `--tighten` 确实写夹具 / 不传 `--root=` 向后兼容 / `--root=` 不存在必须拒绝且不回落真实 / 源码存在 `--root` 解析）+ 破坏夹具 3/3 KILLED | 判据=6 条单测 + 3 变异体；闸门=`scripts/check-file-size.mjs` 本身 + `file-size-ratchet-exempt-growth.test.ts`（尺子不许改大）；账本=本记录 + 对账表（`CAPABILITY-LEDGER.md` 白名单外，由记录方合并） | `git revert` 本轮 commit 即回滚 | **验收绿** |

**分类判定**：不新增外部可观察能力（无新端点 / 工具 / 页面 / 判据面），只把闸的根解析口径改对 →
**修复**，非新功能。

**未顺手修（另立单，按铁律）**：
- `server/scripts/_r107_dogfood.mjs`、`server/scripts/_r108_probe2.mjs` 仍是 `REPO_ROOT` + 不读 cwd
  （但两者都不写盘，风险低）→ 记入剩余 backlog（`R124-C2`）。
- `scripts/check-file-size.mjs` 的 `--tighten` 没有 `--reason` 强制（与 `reanchor-baseline.mjs` 的
  「改尺子必须带人工理由」不一致）→ 记入剩余 backlog（`R124-C3`）。

---

## ③ 逐单红→绿读数

**R124-C1 · 修复 · 来源 backlog R120-C2（R121-C1 残留面）**

① **判据/红**：新建 `server/tests/gate-root-resolve.test.ts`（6 条）。
读数：`vitest run --root server tests/gate-root-resolve.test.ts` → **exit 1，5 failed / 1 passed**。
- 失败项：①（读的是真实清单 97 条而非夹具 2 条）、②（`--tighten` 写了真实清单）、
  ③（夹具没被改写）、⑤（`--root=` 不存在时未拒绝）、⑥（源码无 `--root` 解析）。
- **红的同时坐实了真实损伤**：② 的失败把真实 `scripts/file-size-baseline.json` 改写了
  （33 条 ceiling 下调）。已 `git checkout -- scripts/file-size-baseline.json` 恢复，
  复核 `git diff` 为空、闸 exit 0、97 条豁免不变。

② **实现到绿**：
- `scripts/lib/gate-root.mjs` 新增 `resolveGateRoot(argv, url, up)`：
  `--root=` 显式优先 → 其次 cwd（当 cwd 是仓库根：有 `server/` 或 `scripts/`）→ 最后脚本位置；
  `--root=` 指向不存在的目录时**拒绝**（返回 `rejected`），**不回落真实仓库**。
- `scripts/check-file-size.mjs`：`ROOT` 改由 `resolveGateRoot` 提供；`rejected` 时
  `console.error('[UNEXEC] …')` + `process.exit(2)`；读数上屏「根：…（来源：explicit/cwd/here）」。
- 读数：**exit 1（5 failed / 1 passed）→ 6 passed / exit 0**。

③ **自用验用**（真实入口探针 `_r124_dogfood.mjs`，4 条）：
| 入口 | 读数 |
|---|---|
| [1] cwd=仓库根、不传 `--root=` | exit 0，读真实清单 97 条 ✓ |
| [2] `--root=<夹具>` | exit 0，读夹具清单 2 条，来源=explicit ✓ |
| [3] `--tighten --root=<夹具>` | exit 0，夹具 ceiling 400→351，**真实清单字节不变** ✓ |
| [4] `--root=` 指向不存在目录 | exit 2，UNEXEC，**拒绝回落**，未读真实清单 ✓ |
→ **pass=true**（留痕 `docs/review/round124-dogfood.txt`）

**破坏夹具**（`_r124_mutation_probe.mjs`，基线 green）：
- **M1 KILLED**（忽略 `--root=`，回到 R120-C2 原样）
- **M2 KILLED**（`--root=` 不存在时不拒绝、回落真实根）
- **M3 KILLED**（`--root=` 优先级低于 cwd）
→ **3/3 KILLED**。

> **M2 一度 SURVIVED（判据洞，已补）**：第一版 ⑤ 只断言 `exit 2`，而「清单不可得」也是 exit 2，
> 两种原因读数一样 → 变异体活着。已在 ⑤ 补两条判别力断言
> （`stdout` 不得含 `存量豁免 97 件`、`stderr` 必须含「拒绝回落真实仓库」）→ M2 转 KILLED。
> 这条正是 §18.1「每条判据必须能被破坏夹具打红」要抓的东西。

**判据自身两处算错（已修，非迁就实现）**：
- ③ 的期望值硬编码 350，但物理行口径（含末尾换行）是 351 → 改成断言「ceiling == 实测行数」。
- 夹具 `big.ts` 实测 401 行而 ceiling=400 → 夹具越线；把 ceiling 改为 401。
  两处都是**判据/夹具的错**，实现未改。

④ **对账/账本/提交**：状态 = **验收绿**；见 ⑤⑥ 与「对账表」段。

---

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 6 条单测全绿（纯函数同证据同判决）；typecheck exit 0；行数棘轮闸 exit 0（0 越线）；破坏夹具 3/3 KILLED |
| **L1** 结构化/过程层 | **pass** | 四步齐全：判据/红 → 实现到绿 → 自用验用 → 对账；红→绿读数有机器可读产出（vitest exit 码 + 探针输出 + 变异体读数） |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；按 §18.2 **UNEXEC ≠ PASS**，不计入覆盖率分子，也不替 L0/L1 签字 |
| **L3** 对抗层 | **unexec** | 无独立红队接线（`assessor_not_wired`）；本轮以**破坏夹具**作为 L0 层对抗性证据，不冒充 L3 判决 |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；L2/L3 不可用，**不进分母**。
available 层 2/2 均 pass → 覆盖率 2/2 = 1.0；无 fail → **RunVerdict = pass**（非 inconclusive）。

**基线豁免**：既有红 8 条（5 文件，环境类）与本轮无关；本轮**引入新红 = 0**。

---

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run --root server tests/gate-root-resolve.test.ts` | **6 passed / 0 failed，exit 0** |
| 调用方回归 | `vitest run --root server tests/file-size-ratchet-exempt-{growth,shrink,shrink-legal}.test.ts` | **22 passed / 0 failed，exit 0**（改前改后均绿） |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1759 文件 / 0 越线**（根来源=cwd） |
| 全量（server） | `vitest run --root server --reporter=json` | 4638 tests：**4628 passed / 8 failed / 2 pending**；1818 suites / 10 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 8 failed → 现在 8 failed；**+6 passed** = 本轮 6 条新判据）。
本轮 6 条新判据在全量里确认全绿（`gate-root-resolve.test.ts`，status=passed）。

**既有红名单（基线豁免 · 8 条 / 5 文件 · 环境类，与轮 123 逐条一致）**：
`version-ssot-check`（3）、`agent/playbook-injection`（1，手册指纹）、`scripts/check-defects`（1，台账负债条数）、
`scripts/check-review-independence-crlf`（1）、`scripts/check-review-independence`（2，依赖本地 tag）。
**不在本轮范围**，不立新单。

**全量原始读数**：`docs/review/_r124_full_after.json`（1.8MB）。

---

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round124-rsi-round.md` |
| 新增源码 | `scripts/lib/gate-root.mjs`（新增 `resolveGateRoot`，62 行） |
| 接线改动 | `scripts/check-file-size.mjs`（改用 `resolveGateRoot` + 根来源上屏 + 拒绝回落，164 行） |
| 新增测试 | `server/tests/gate-root-resolve.test.ts`（6 条，144 行） |
| 破坏夹具 | `docs/review/_r124_mutation_probe.mjs`（3/3 KILLED） |
| 自用探针 | `docs/review/_r124_dogfood.mjs`（4 入口 pass=true） |
| 自用留痕 | `docs/review/round124-dogfood.txt` |
| 辅助探针 | `docs/review/_r124_sum.mjs`、`_r124_reconcile.mjs`、`_r124_cleanup.mjs` |
| 全量原始读数 | `docs/review/_r124_full_after.json` |
| 主日志合并节 | 见文末「合并节（供主日志追加）」段，由记录方合并进 `RSI-REVIEW-LOG-NEW.md` |

**提交**：见「对账表」段（`git add` 精确路径，不携带既有脏文件）。

---

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R124-C1**（闸根解析尊重 `--root=`） | **本轮验收绿** |
| **R124-C2**（`server/scripts/_r107_dogfood.mjs`、`_r108_probe2.mjs` 仍 `REPO_ROOT`+不读 cwd） | 新立单（低风险：两者都不写盘） |
| **R124-C3**（`check-file-size.mjs --tighten` 无 `--reason` 强制，与 `reanchor-baseline.mjs` 口径不一致） | 新立单（改尺子应带人工理由 + 审计） |
| R120-C3（drift 25 条从未重锚 → 围栏恒 exit 1） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类可写部分，未动（本轮只做 1 张单） |
| R119-C2/C3、R118-C3、R114-C3、R115-C2/C3、R116-C3、R112-C2/C3、R110-C2、R118-C1、R119-C1 | 需人裁决 / 可关闭，未动 |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外，未直读/直改 → 由记录方/有权限侧落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：`R124-C3`（给 `--tighten` 加 `--reason` + 审计行）—— 与本轮同一靶区，
是把「改尺子必须留痕」补齐的下一块；`R124-C2` 次之。

---

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 | 1（R124-C1，backlog R120-C2 残留面） |
| 变更单数 | 1（修复 · 闸的根解析） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（5 failed / 1 passed）→ 6 passed / exit 0 |
| 破坏夹具 | ✅ 3/3 KILLED（M2 一度 SURVIVED，已补判别力断言转 KILLED） |
| 自用探针 | ✅ 4 入口 pass=true |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ✅ exit 0，1759 文件 / 0 越线 |
| 本轮新红 | **0**（+6 passed） |
| 既有红 | 8 条 / 5 文件（基线豁免，环境类，与轮 123 一致） |
| 写范围合规 | ✅ 仅 `scripts/`、`server/tests/`、`docs/review/` |
| 真实 baseline 未被碰 | ✅ `git diff -- scripts/file-size-baseline.json` 为空 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。
- backlog 条目状态未直改（`.self-upgrade/` 在写白名单外）。
- **本轮红的那次运行真的改写了真实 `scripts/file-size-baseline.json`**（33 条 ceiling），
  已恢复且复核干净；这条损伤是「用真实仓库当验用环境」的实证，已写进本记录。

---

## 合并节（供主日志追加 · RSI-REVIEW-LOG-NEW.md）

### 轮 124 · 自主 RSI（backlog 择优）· 独立自主一轮第 1/1 轮

**择优**：`R124-C1` ← backlog `R120-C2`（闸脚本根解析忽略 `--root=` → 误写真实 baseline）。
R121-C1 只修了 `reanchor-baseline.mjs`，**同一死法的第二处**在 `scripts/check-file-size.mjs` 仍在。

**变更单**：1 张（修复 · 闸的根解析）。

**红→绿**：`vitest run --root server tests/gate-root-resolve.test.ts` → exit 1（5 failed / 1 passed）
→ 实现 → 6 passed / exit 0。破坏夹具 3/3 KILLED（M2 一度 SURVIVED，补判别力断言后转 KILLED）。
自用探针 4 入口 pass=true。

**实测损伤（已恢复）**：跑红那次 `--tighten --root=<夹具>` 改写了**真实**
`scripts/file-size-baseline.json` —— **33 条 ceiling 被下调**（`judge.service.ts` 1149→582、
`checkpoint.service.ts` 1437→1298、`openai-compatible.adapter.ts` 710→635 等），
`_tightenedAt` 被刷成本轮时间。已 `git checkout` 恢复，`git diff` 为空、闸 exit 0、97 条豁免不变。

**判据塔**：L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass。

**全量回归**：4638 tests，4628 passed / 8 failed / 2 pending，exit 1（既有红 8 条 / 5 文件，与轮 123 一致）。
本轮引入新红 = **0**，+6 passed（= 本轮 6 条新判据）。

**剩余 backlog**：R124-C2（两个 dogfood 脚本仍 `REPO_ROOT`+不读 cwd，不写盘，低风险）、
R124-C3（`check-file-size --tighten` 无 `--reason` 强制，与 `reanchor-baseline` 口径不一致）、
R120-C3 / R84-C1（需人裁决）、其余授权类未动。

token 账：本轮 prompt=由宿主提供（Agent 不可见）/ completion=由宿主提供（Agent 不可见）
（来源：§15.2「Agent 自身拿不到 usage → 写『由宿主提供』，不许估算、不许编造」；驱动补录）
