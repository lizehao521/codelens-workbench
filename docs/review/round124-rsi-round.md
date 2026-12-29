# 轮 124 · 自主 RSI 处理上一轮遗留（backlog 择优）· 收尾重跑第 3/3 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交已完成，闸门 exit 0。剩余的脏文件（`scripts/reanchor-baseline.mjs` 等）是**既有的**，不是本轮改动——本轮只提交了 11 个文件。

---

# 轮 124 收口正文 · 自主 RSI（backlog 择优）· 独立自主一轮第 1/1 轮

## ① 自主 RSI 择优声明

**选中的单**：`R124-C1` —— **闸脚本的根解析必须尊重 `--root=`**（backlog `R120-C2` 的残留面）

**择优理由**（影响面 × 风险 × 依赖）：

- **影响面最大**：R120-C2 的故障模式是「闸的基准文件被改到真实仓库上，而验用者以为自己在临时夹具里」。R121-C1 只修了 `scripts/reanchor-baseline.mjs`，**同一故障模式的第二处仍在**：`scripts/check-file-size.mjs` 的 `ROOT` 由 `rootFromHere(import.meta.url)` 得到，**完全忽略 `--root=`**，而它有 `--tighten` 这条会写入文件的出口。
- **风险最高（本轮实测坐实）**：运行失败测试的那次 `--tighten --root=<夹具>`，真的改写了**真实** `scripts/file-size-baseline.json` —— **33 条 ceiling 被下调**（`judge.service.ts` 1149→582、`checkpoint.service.ts` 1437→1298、`openai-compatible.adapter.ts` 710→635 等），`_tightenedAt` 被刷成本轮时间。已用 `git checkout` 恢复并复核干净（`git diff` 为空、闸 exit 0、97 条豁免不变）。
- **依赖为零**：无前置阻塞；修法与 R121-C1 同口径（`--root=` > cwd（是仓库根时）> 脚本位置）。
- 其余 backlog 项（R120-C3 需人裁决、R84-C1 需人决策、R83-C5/R98-C2/R99-C2/R100-C2 授权类）影响面均小于本轮这张「闸改真实基准文件」的失败。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R124-C1 | 修复（闸的根解析） | backlog R120-C2（R121-C1 残留面） | `scripts/lib/gate-root.mjs`（新增 `resolveGateRoot`，62 行）；`scripts/check-file-size.mjs`（改用 `resolveGateRoot` + 根来源上屏 + 拒绝回落，164 行）；新增 `server/tests/gate-root-resolve.test.ts`（6 条，144 行） | 6 条判据 + 破坏夹具 3/3 KILLED | 判据=6 单测+3 变异体；闸门=行数棘轮闸 + `file-size-ratchet-exempt-growth.test.ts`；账本=本记录+对账表 | `git revert b209da5` | **验收绿** |

**未顺手修（另立单，按铁律）**：R124-C2（`_r107_dogfood.mjs`、`_r108_probe2.mjs` 仍 `REPO_ROOT`+不读 cwd，两者都不写盘）；R124-C3（`--tighten` 无 `--reason` 强制，与 `reanchor-baseline.mjs` 口径不一致）。

## ③ 逐单红→绿读数

**R124-C1 · 修复 · 来源 backlog R120-C2**

① **判据/红**：新建 6 条判据 → `vitest run --root server tests/gate-root-resolve.test.ts` → **exit 1，5 failed / 1 passed**。失败项：①读真实清单 97 条而非夹具 2 条、②`--tighten` 写了真实清单、③夹具未被改写、⑤`--root=` 不存在未拒绝、⑥源码无 `--root` 解析。**失败同时坐实真实损伤**（33 条 ceiling 被下调），已恢复。

② **实现到绿**：`gate-root.mjs` 新增 `resolveGateRoot`（显式 `--root=` 优先 → cwd 是仓库根则用 cwd → 否则脚本位置；`--root=` 指向不存在目录**拒绝**、不回落）；`check-file-size.mjs` 接线并上屏「根：…（来源：explicit/cwd/here）」，拒绝时 `[UNEXEC]` + exit 2。**读数：exit 1（5 failed / 1 passed）→ 6 passed / exit 0**。

③ **自用验用**（4 条真实入口探针，`_r124_dogfood.mjs`，留痕 `round124-dogfood.txt`）：
| 入口 | 读数 |
|---|---|
| [1] cwd=仓库根、不传 `--root=` | exit 0，读真实清单 97 条 ✓ |
| [2] `--root=<夹具>` | exit 0，读夹具清单 2 条，来源=explicit ✓ |
| [3] `--tighten --root=<夹具>` | exit 0，夹具 400→351，**真实清单字节不变** ✓ |
| [4] `--root=` 指向不存在目录 | exit 2，UNEXEC，**拒绝回落**，未读真实清单 ✓ |
→ **pass=true**

**破坏夹具**：**M1 KILLED**（忽略 `--root=`）/ **M2 KILLED**（不存在时不拒绝、回落真实根）/ **M3 KILLED**（`--root=` 优先级低于 cwd）→ **3/3 KILLED**。
> **M2 一度 SURVIVED（判据洞，已补）**：第一版 ⑤ 只断言 `exit 2`，而「清单不可得」也是 exit 2，读数一样 → 变异体存活。已补两条判别力断言（`stdout` 不得含「存量豁免 97 件」、`stderr` 必须含「拒绝回落真实仓库」）→ M2 转 KILLED。

**判据自身两处算错（已修，非迁就实现）**：③ 期望值硬编码 350 而物理行口径是 351 → 改成断言「ceiling == 实测行数」；夹具 `big.ts` 实测 401 行而 ceiling=400 → 夹具越线，ceiling 改 401。两处都是**判据/夹具的错**，实现未改。

④ **对账/账本/提交**：状态=**验收绿**；提交 `b209da5`（11 文件精确路径，暂存区核对无既有脏文件被携带）；账本=本记录 + 对账表。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 6 条单测全绿；typecheck exit 0；行数棘轮闸 exit 0（0 越线）；破坏夹具 3/3 KILLED |
| **L1** 结构化/过程层 | **pass** | 四步齐全；红→绿读数有机器可读产出（vitest exit 码 + 探针 + 变异体读数） |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；**UNEXEC ≠ PASS**，不计入覆盖率分子，也不替 L0/L1 签字 |
| **L3** 对抗层 | **unexec** | 无独立红队接线（`assessor_not_wired`）；本轮以**破坏夹具**作为 L0 层对抗性证据，不冒充 L3 判决 |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；L2/L3 不进分母。available 层 2/2 均 pass → 覆盖率 1.0；无 fail → **RunVerdict = pass**。
**基线豁免**：既有红 8 条与本轮无关；**本轮引入新红 = 0**。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run tests/gate-root-resolve.test.ts` | **6 passed / 0 failed，exit 0** |
| 调用方回归 | `vitest run tests/file-size-ratchet-exempt-{growth,shrink,shrink-legal}.test.ts` | **22 passed / 0 failed，exit 0** |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1759 文件 / 0 越线**（根来源=cwd） |
| 全量（server） | `vitest run --root server --reporter=json` | 4638 tests：**4628 passed / 8 failed / 2 pending**；1818 suites / 10 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 8 failed → 现在 8 failed；**+6 passed** = 本轮 6 条新判据，在全量里确认 status=passed）。
**既有红名单（基线豁免 · 8 条 / 5 文件 · 环境类，与轮 123 逐条一致）**：`version-ssot-check`（3）、`agent/playbook-injection`（1，手册指纹）、`scripts/check-defects`（1）、`scripts/check-review-independence-crlf`（1）、`scripts/check-review-independence`（2，依赖本地 tag）。不在本轮范围，不立新单。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round124-rsi-round.md` |
| 新增源码 | `scripts/lib/gate-root.mjs`（新增 `resolveGateRoot`） |
| 接线改动 | `scripts/check-file-size.mjs` |
| 新增测试 | `server/tests/gate-root-resolve.test.ts`（6 条） |
| 破坏夹具 | `docs/review/_r124_mutation_probe.mjs`（3/3 KILLED） |
| 自用探针 + 留痕 | `docs/review/_r124_dogfood.mjs`、`docs/review/round124-dogfood.txt` |
| 辅助探针 | `docs/review/_r124_sum.mjs`、`_r124_reconcile.mjs`、`_r124_cleanup.mjs` |
| 全量原始读数 | `docs/review/_r124_full_after.json`（1.8MB） |
| 主日志合并节 | 见 `round124-rsi-round.md` 末「合并节（供主日志追加）」，由记录方合并进 `RSI-REVIEW-LOG-NEW.md` |
| 提交 | `b209da5`（11 文件精确路径） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R124-C1** | **本轮验收绿** |
| **R124-C2**（`_r107_dogfood.mjs`、`_r108_probe2.mjs` 仍 `REPO_ROOT`+不读 cwd） | 新立单（低风险：两者都不写盘） |
| **R124-C3**（`check-file-size --tighten` 无 `--reason` 强制） | 新立单（改基准文件应带人工理由+审计） |
| R120-C3（drift 25 条从未重锚 → 围栏恒 exit 1） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类可写部分，未动（本轮只做 1 张单） |
| R119-C2/C3、R118-C3、R114-C3、R115-C2/C3、R116-C3、R112-C2/C3、R110-C2、R118-C1、R119-C1 | 需人裁决 / 可关闭，未动 |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外，未直读/直改 → 由记录方落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：`R124-C3`（给 `--tighten` 加 `--reason` + 审计行）—— 与本轮同一靶区，把「改基准文件必须留痕」补齐；`R124-C2` 次之。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 | 1（R124-C1） |
| 变更单数 | 1（修复） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（5 failed / 1 passed）→ 6 passed / exit 0 |
| 破坏夹具 | ✅ 3/3 KILLED（M2 一度 SURVIVED，已补判别力断言转 KILLED） |
| 自用探针 | ✅ 4 入口 pass=true |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ✅ exit 0，1759 文件 / 0 越线 |
| 本轮新红 | **0**（+6 passed） |
| 既有红 | 8 条 / 5 文件（基线豁免，与轮 123 一致） |
| 写范围合规 | ✅ 仅 `scripts/`、`server/tests/`、`docs/review/` |
| 真实 baseline 未被碰 | ✅ `git diff -- scripts/file-size-baseline.json` 为空 |
| 精确路径提交 | ✅ `b209da5`，暂存区 = 本轮 11 文件，无既有脏文件 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。
- backlog 条目状态未直改（`.self-upgrade/` 在写白名单外）。
- **本轮运行失败测试的那次真的改写了真实 `scripts/file-size-baseline.json`**（33 条 ceiling），已恢复且复核干净；这条损伤是「用真实仓库当验用环境」的实证，已写进记录。

token 账：本轮 prompt=9156627 / completion=30768（来源：session_r124.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。