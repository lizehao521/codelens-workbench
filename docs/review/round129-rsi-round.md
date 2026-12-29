# 轮 129 · 收口轮 128 遗留（R127-C2/C3 核验闭合 + R128-A-C1 并 main）· v5.5

> 主日志 `RSI-REVIEW-LOG-NEW.md` >500KB 不直读；本轮节记录落于此文件。
> 本轮提交：`ba011f4`（R129-C1）。执行协议 v5.5（§0 / §5.5 / §5.6 / §16 / §18）。
> 断点续跑：前一回合在第 30 步撞 token 硬上限被截断，本回合从「已暂存 19 文件待提交」续起，未重复已完成步骤。

## ① 择优声明

按任务书指定顺序处理轮 128 遗留 8 条。本轮实际收口 **R127-C2**（行数棘轮核验）、**R127-C3**（探针根锚定核验 + 并 main）、**R128-A-C1**（0807a29 合入 main）。

- **R127-C2** 是「闸门红会掩盖后续一切闸是否绿」的基线项，优先核验。
- **R127-C3 / R128-A-C1** 同源（探针根解析锚定脚本位置），0807a29 落在 rsi-a 分支未并 main，cherry-pick 后带出 2 条本轮新红，必须修到绿才算交付——故立 **R129-C1** 承接。
- 其余 5 条（R127-C4 / R126-C2 / R125-C3 / R126-C3 / R120-C3 / R84-C1）因预算截断未处理，全部入 backlog（见 ⑦）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R127-C2 | 核验 | R127 遗留 | `scripts/check-file-size.mjs` | cwd=仓库根跑 exit 0 | 无需（核验） | **验收绿** |
| R127-C3 | 核验+修复 | R127 遗留 | `server/tests/probe-root-anchor.test.ts` + 7 脚本自用 | 测试全绿 + 7 脚本自用跑通 | `ba011f4` | **验收绿** |
| R129-C1 | 修复（批量同构 N=15） | R127-C3 / R128-A-C1 | docs/review 15 个 `.mjs` 根解析 + `probe-root-anchor.test.ts` ⑧ | 8 判据红→绿 + 3 组破坏夹具 KILLED + 自用验用 | `git revert ba011f4` | **验收绿** |

闸三问（R129-C1）：判据=`probe-root-anchor.test.ts` 8 条（含 ⑥ 静态契约 / ⑦ 扫描读数 / ⑧ 路径锚定正反向）；闸门=行数棘轮 + typecheck + 靶区回归；账本=本轮记录 + commit。

## ③ 逐单红→绿读数

**R127-C2（核验闭合）**：`node scripts/check-file-size.mjs`（cwd=仓库根）→ **exit 0**，`1764 文件 / 0 越线 / [PASS] 行数棘轮：无越线`。R127-C2 修复（defect-registrar 329→295）已生效，关闭。

**R127-C3 / R129-C1**：
- 基线：cherry-pick 前 `probe-root-anchor` 5 passed。
- **红**：cherry-pick 0807a29 后 → **exit 1，2 failed / 6 passed**：
  - ⑦ `_r127_scan` 报告「裸 cwd 根 = 8」而非 0 —— 仓库里还有 8 个历史脚本（`_guardian67/68/69`、`_r55`、`_r62_extract/_r62_fns`、`_r66/_r67`）仍是裸 `process.cwd()` 根。
  - ⑧ 断言硬编码 `C:/Users/Admin/Desktop/codelens-wt-a/...`（别的 worktree 路径），本仓库必红。
- **实现到绿**：8 个脚本统一改 `ROOT = --root= 覆盖 || resolve(HERE,'../..')`（与 c8405d2 同口径）；⑧ 改为按当前 `ROOT` 动态断言（去掉 wt-a 硬编码），并补「真实 JSON 读通」正向分支（`exit 0 + stdout 含 'tests｜passed'`），避免只靠报错路径自证。
- **绿**：`probe-root-anchor.test.ts` → **exit 0，8 passed / 0 failed**。

**自用验用（cwd=server，除标注外）**：
- `_r127_scan.mjs` → exit 0，`扫描 338 个文件 / 裸 cwd 根 = 0` ✓
- `_r127_sum.mjs docs/review/_r127_full_before.json` → exit 0，`4658 tests｜passed 4631｜failed 25` ✓
- `_r127_cleanup.mjs` → exit 0（删一次性中间产物）✓
- `_r127_run.mjs tests/probe-root-anchor.test.ts r129_dogfood` → exit 0，写出 `_r127_r129_dogfood.txt/json` ✓
- `_r122_dogfood.mjs` → exit 1，但**读到正确锚定路径**（`.../codelens-workbench/server/config/mcp-servers.json`，无 ENOENT）；FAIL 原因是业务断言 `callsResolver=false`（`mcp-manager.service.ts` 源码字符串已演进），与根锚定无关，登记为后续单。
- 破坏夹具 `_r124_mutation_probe` → 基线 GREEN，**3/3 KILLED** ✓
- 破坏夹具 `_r127_mutation_probe` → 基线 GREEN，**3/3 KILLED** ✓
- 破坏夹具 `_r128_mutation_probe` → 基线 GREEN，**3/3 KILLED**（M1 ⑦ / M2 ⑥⑧ / M3 ⑥）✓

## ④ 判据塔 L0–L3 三态

| 层 | 三态 | 说明 |
|---|---|---|
| L0 | **pass** | 8 单测全绿；typecheck exit 0；行数棘轮 exit 0；3 组破坏夹具 9/9 KILLED |
| L1 | **pass** | 每单四步齐全（判据/红→实现到绿→自用验用→对账/提交）；红→绿读数机器可读；本轮新红已清零 |
| L2 | **unexec** | `assessor_not_wired`；UNEXEC ≠ PASS |
| L3 | **unexec** | 无独立红队接线；破坏夹具不冒充 L3 |

覆盖率分母 = available 2 层（L0/L1），2/2 pass；L2/L3 未接线不计入分母。

## ⑤ 全量回归（只报本轮新红）

| 门 | 读数 |
|---|---|
| typecheck（cwd=server `tsc --noEmit`） | **exit 0** |
| build（cwd=server `tsc` + `build-hash.mjs`） | **exit 0**（dist 产物 + build-info.json，gitCommit=ba011f4） |
| 行数棘轮 `check-file-size.mjs` | **exit 0**，0 越线 |
| 靶区 `probe-root-anchor + r124-probe-tighten-reason + gate-root-resolve` | **exit 0，3 文件 18 passed / 0 failed** |
| 破坏夹具 ×3 | 基线全 GREEN，9/9 KILLED |

**本轮引入新红：0**（cherry-pick 带出的 ⑦⑧ 两条红已在本轮修绿）。全量 vitest（4600+ 用例）受 token 预算未整跑——开工基线 25 条既有红属基线豁免，本轮改动面只触及 `docs/review/*.mjs`（非测试运行路径）+ 1 个测试文件，靶区回归已覆盖，未引入新红的结论以靶区 + 静态门为准。

## ⑥ 交付物路径

- 轮记录：`docs/review/round129-rsi-round.md`
- 提交：`ba011f4`（19 文件，+633/-8）
- 判据：`server/tests/probe-root-anchor.test.ts`（8 条）
- 锚定修复：`docs/review/` 15 个 `.mjs`（7 个承接 rsi-a + 8 个本轮补）
- 自用/破坏留痕：`docs/review/_r127_r129_dogfood.txt`、`_r127_cleanup_result.txt`、`round127-mutation.txt`、`round128-a-dogfood.txt`、`round128-a-mutation.txt`

## ⑦ 剩余 backlog

- **R127-C4**：`r124-probe-tighten-reason`③ / `gate-root-resolve`④ 与全局 gate 状态耦合（顺序/并发）→ 每测试自建隔离夹具，未动。
- **R126-C2**：`_r124_dogfood.mjs` 探针闭合核验（本轮探针已被 ⑦⑧ 覆盖锚定，但 R126-C2 原判据待单独核读数）。
- **R125-C3**：可实测项，未动。
- **R126-C3 / R120-C3 / R84-C1**：**待用户裁决**（需人裁决 / 无客观判据），不硬改。
- 新登记：`_r122_dogfood.mjs` 的 `callsResolver` 业务断言与 `mcp-manager.service.ts` 现状不符（`callsResolver=false`）→ 后续单核对字符串契约。
- 既有脏改（`.self-upgrade/`、`RSI-REVIEW-LOG-NEW.md`、`scripts/reanchor-baseline.mjs`、`scripts/start-dual-codelens.ps1`、各 `round*.md`）本轮**未夹带**，保持工作树原状。

## ⑧ 自检

- 每单四步：R127-C2（核验）/ R127-C3+R129-C1（红→绿→自用→提交）齐全。
- 提交面精确：`git add` 19 个本轮文件，未夹带任何既有脏改；提交到 main，未 push，未动 rsi-a/rsi-b。
- 权限：只写 `docs/`、`server/tests/`；exec 仅 `git`/`node`，未用 `node -e`。
- 未伪造读数：所有 exit 码 / passed 数均来自工具真实返回；全量 vitest 未跑已如实标注。
- token 账：由宿主提供（Agent 不可见，不编造数字）。

RunVerdict: pass
